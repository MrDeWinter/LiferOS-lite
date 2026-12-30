import type { AgentRef, CampaignStep, CrmCampaign, CrmRecordType, CrmView, EmailTemplate, FilterOperator, FollowUpWho, PersonId, ViewFilter, ViewSort, ViewType } from '../../../types/crm';
import {
  asAgent,
  campaignsIn,
  crmState,
  deleteCampaign,
  deleteEmailTemplate,
  deleteView,
  markNotificationsRead,
  newId,
  notificationsFor,
  nowIso,
  requestApproval,
  saveCampaign,
  saveEmailTemplate,
  saveView,
  viewsFor,
} from '../../crm/store';
import { fieldOf, recordTitle, RECORD_TYPES as TYPE_DEFS } from '../../crm/schema';
import { TEMPLATE_BLANKS, fillTemplate, templateValuesFor } from '../../crm/emails';
import { LEFT_OUT_LABEL, audienceOf, campaignNumbers, sendStep } from '../../crm/campaigns';
import { defaultViewSettings } from '../../crm/query';
import { RANGES, computeDashboard, type RangeId } from '../../crm/dashboard';
import { computeJobInsights } from '../../jobs/insights';
import { jobProfileOf } from '../../jobs/jobSearch';
import { htmlToText } from '../../jobs/freehire';
import { mailjetKeys } from '../../mailjet';
import { mailAccountsOf } from '../../mail/accounts';
import { Refused, clean, day, textToHtml } from '../shared';
import type { Run } from '../crmRun';
import type { Handler } from './records';

/**
 * The CRM's tools for email templates, campaigns, saved views, the dashboard and notifications
 * (tools/crmMore.mjs). Templates and campaigns belong to a space (its editors change them); views are the
 * person's own unless shared; starting a campaign reaches people, so it follows the connection's sending.
 */

const BLANK_LABELS = TEMPLATE_BLANKS.map((b) => b.label);
const blanksIn = (text: string) => BLANK_LABELS.filter((label) => text.toLowerCase().includes(`[${label.toLowerCase()}]`));

// ---- Email templates ---------------------------------------------------------------------------------

function templateFor(run: Run, id: unknown) {
  for (const space of run.spaces()) {
    const template = space.emailTemplates?.find((t) => t.id === clean(id, 120));
    if (template) return { space, template };
  }
  throw new Refused('There’s no email template with that id that this connection may see. crm_list_templates gives them.');
}

const listTemplates: Handler = (run, args) => {
  const spaces = args.spaceId ? [run.space(args.spaceId)] : run.spaces();
  const templates = spaces.flatMap((space) =>
    (space.emailTemplates ?? []).map((t) => ({ id: t.id, name: t.name, subject: t.subject, space: space.name, blanks: blanksIn(`${t.subject} ${t.html}`), changed: day(t.updatedAt) })),
  );
  return { result: { templates }, summary: `Listed ${templates.length} email templates` };
};

const getTemplate: Handler = (run, args) => {
  const { space, template } = templateFor(run, args.id);
  return { result: { id: template.id, name: template.name, space: space.name, subject: template.subject, body: htmlToText(template.html), html: template.html, blanks: blanksIn(`${template.subject} ${template.html}`) }, summary: `Read the template ${template.name}` };
};

const fillTemplateTool: Handler = (run, args) => {
  const { template } = templateFor(run, args.id);
  const record = run.record(args.recordId);
  const me = run.personNameOf(run.personId) ?? '';
  const values = templateValuesFor(run.s, run.personId, me, record, (record as { email?: string }).email);
  const filled = fillTemplate(template, values);
  return {
    result: { subject: filled.subject, body: htmlToText(filled.html), ...(filled.missing.length ? { missing: filled.missing, note: 'These blanks have nothing to fill them: fill them in yourself before sending, or leave them out.' } : {}) },
    summary: `Filled ${template.name} for ${recordTitle(record)}`,
  };
};

function editableTemplateSpace(run: Run, spaceId: unknown) {
  const space = run.space(spaceId);
  run.needEdit(space);
  return space;
}

const createTemplate: Handler = (run, args) => {
  const space = editableTemplateSpace(run, args.spaceId);
  const name = clean(args.name, 120);
  const subject = clean(args.subject, 300);
  const body = clean(args.body, 50_000);
  if (!name || !subject || !body) throw new Refused('A template needs a name, a subject and a body.');
  const saved = saveEmailTemplate(run.personId, space.id, { id: newId('tpl'), name, subject, html: textToHtml(body), updatedAt: '' });
  if (!saved) throw new Refused('The template couldn’t be saved.');
  return { result: { created: true, template: { id: saved.id, name, blanks: blanksIn(`${subject} ${body}`) } }, summary: `Added the template ${name}` };
};

const updateTemplate: Handler = (run, args) => {
  const { space, template } = templateFor(run, args.id);
  run.needEdit(space);
  const next: EmailTemplate = {
    ...template,
    ...(clean(args.name, 120) ? { name: clean(args.name, 120) } : {}),
    ...(clean(args.subject, 300) ? { subject: clean(args.subject, 300) } : {}),
    ...(clean(args.body, 50_000) ? { html: textToHtml(clean(args.body, 50_000)) } : {}),
  };
  const saved = saveEmailTemplate(run.personId, space.id, next);
  if (!saved) throw new Refused('The template couldn’t be saved.');
  return { result: { changed: true, template: { id: saved.id, name: saved.name } }, summary: `Changed the template ${saved.name}` };
};

const deleteTemplate: Handler = (run, args) => {
  const { space, template } = templateFor(run, args.id);
  run.needEdit(space);
  deleteEmailTemplate(run.personId, space.id, template.id);
  return { result: { deleted: true, id: template.id }, summary: `Deleted the template ${template.name}` };
};

// ---- Campaigns ---------------------------------------------------------------------------------------

function campaignFor(run: Run, id: unknown) {
  const campaign = run.s.campaigns.find((c) => c.id === clean(id, 120));
  const space = campaign ? run.spaces().find((sp) => sp.id === campaign.spaceId) : undefined;
  if (!campaign || !space) throw new Refused('There’s no campaign with that id that this connection may see. crm_list_campaigns gives them.');
  return { campaign, space };
}

const campaignLine = (c: CrmCampaign) => {
  const n = campaignNumbers(c);
  return {
    id: c.id,
    name: c.name,
    state: c.status,
    audience: c.audience,
    to: `${c.recordType}s`,
    emails: c.steps.length,
    ...(c.sendAt ? { sendAt: c.sendAt } : {}),
    ...(c.recipients.length ? { results: { people: n.people, sent: n.sent, opened: n.opened, clicked: n.clicked, bounced: n.bounced, unsubscribed: n.unsubscribed, replied: n.replied } } : {}),
    ...(c.problem ? { problem: c.problem } : {}),
  };
};

const listCampaigns: Handler = (run, args) => {
  const spaces = args.spaceId ? [run.space(args.spaceId)] : run.spaces();
  const campaigns = spaces.flatMap((sp) => campaignsIn(run.s, sp.id).map((c) => ({ ...campaignLine(c), space: sp.name })));
  return { result: { campaigns }, summary: `Listed ${campaigns.length} campaigns` };
};

const getCampaign: Handler = (run, args) => {
  const { campaign, space } = campaignFor(run, args.id);
  const started = campaign.status !== 'draft';
  const audience = started ? null : audienceOf(run.s, campaign);
  const leftOut = audience
    ? Object.entries(
        audience.leftOut.reduce<Record<string, string[]>>((by, { record, why }) => {
          (by[LEFT_OUT_LABEL[why]] ??= []).push(recordTitle(record));
          return by;
        }, {}),
      ).map(([why, names]) => ({ why, count: names.length, people: names.slice(0, 20) }))
    : undefined;
  const view = campaign.viewId ? run.s.views.find((v) => v.id === campaign.viewId) : undefined;
  return {
    result: {
      ...campaignLine(campaign),
      space: space.name,
      from: campaign.from,
      group: view ? `the view “${view.name}”` : `every ${campaign.recordType} in the space`,
      tracking: campaign.track,
      ...(audience ? { goesTo: audience.included.length, leftOut } : { people: campaign.recipients.length }),
      steps: campaign.steps.map((st, i) => ({
        id: st.id,
        ...(i === 0 ? {} : { afterDays: st.afterDays, to: st.who }),
        subject: st.subject,
        body: htmlToText(st.html),
        ...(st.sentAt ? { sentAt: st.sentAt, results: campaignNumbers(campaign, st.id) } : {}),
      })),
    },
    summary: `Read the campaign ${campaign.name}`,
  };
};

/** The campaign's emails from what the agent sent: the first, then follow-ups. */
function stepsFrom(given: unknown, before: CampaignStep[] = []): CampaignStep[] {
  if (!Array.isArray(given) || given.length === 0) throw new Refused('A campaign needs at least one email (steps).');
  return (given as Record<string, unknown>[]).slice(0, 10).map((st, i) => {
    const subject = clean(st?.subject, 300);
    const body = clean(st?.body, 50_000);
    if (!subject || !body) throw new Refused(`Email ${i + 1} needs a subject and a body.`);
    const who: FollowUpWho = st?.who === 'everyone' || st?.who === 'not-clicked' ? st.who : 'not-opened';
    return {
      id: before[i]?.id ?? newId('step'),
      afterDays: i === 0 ? 0 : Math.min(60, Math.max(1, Math.round(Number(st?.afterDays) || 3))),
      who: i === 0 ? 'everyone' : who,
      subject,
      html: textToHtml(body),
    };
  });
}

function groupFrom(run: Run, spaceId: string, recordType: 'lead' | 'contact', viewId: unknown): { viewId?: string; filters: ViewFilter[] } {
  const id = clean(viewId, 120);
  if (!id) return { filters: [] };
  const view = viewsFor(run.s, run.personId, spaceId, recordType).find((v) => v.id === id);
  if (!view) throw new Refused(`There’s no saved view of ${recordType}s with that id in this space. crm_list_views gives them.`);
  return { viewId: view.id, filters: [...view.filters] };
}

const createCampaign: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  if (space.kind === 'jobs') throw new Refused('Campaigns are for sales spaces.');
  run.needEdit(space);
  const name = clean(args.name, 120);
  if (!name) throw new Refused('A campaign needs a name.');
  const recordType = args.recordType === 'contact' ? 'contact' : 'lead';
  run.need(recordType, 'read');
  const account = mailAccountsOf(run.personId)[0];
  const now = nowIso();
  const campaign: CrmCampaign = {
    id: newId('camp'),
    spaceId: space.id,
    ownerId: run.personId,
    name,
    audience: args.audience === 'consumer' ? 'consumer' : 'business',
    recordType,
    ...groupFrom(run, space.id, recordType, args.viewId),
    from: { name: account?.name || run.personNameOf(run.personId) || '', address: account?.email ?? '' },
    track: args.track !== false,
    steps: stepsFrom(args.steps),
    status: 'draft',
    recipients: [],
    createdAt: now,
    updatedAt: now,
  };
  const saved = saveCampaign(run.personId, campaign);
  if (!saved) throw new Refused('The campaign couldn’t be saved.');
  const audience = audienceOf(crmState(), saved);
  return {
    result: {
      created: true,
      campaign: campaignLine(saved),
      goesTo: audience.included.length,
      leftOut: audience.leftOut.length,
      ...(saved.from.address ? {} : { note: 'It has no sender address yet: the person chooses one in LiferOS (CRM → Campaigns) before it goes out.' }),
    },
    summary: `Drafted the campaign ${name}`,
  };
};

const updateCampaign: Handler = (run, args) => {
  const { campaign, space } = campaignFor(run, args.id);
  run.needEdit(space);
  if (campaign.status !== 'draft') throw new Refused('Only a campaign that hasn’t gone out can be changed.');
  const recordType = args.recordType === 'contact' || args.recordType === 'lead' ? args.recordType : campaign.recordType;
  const group = args.viewId !== undefined ? groupFrom(run, space.id, recordType, args.viewId) : recordType !== campaign.recordType ? { filters: [] } : { viewId: campaign.viewId, filters: campaign.filters };
  const next: CrmCampaign = {
    ...campaign,
    ...(clean(args.name, 120) ? { name: clean(args.name, 120) } : {}),
    ...(args.audience === 'business' || args.audience === 'consumer' ? { audience: args.audience } : {}),
    recordType,
    viewId: group.viewId,
    filters: group.filters,
    ...(typeof args.track === 'boolean' ? { track: args.track } : {}),
    ...(args.steps !== undefined ? { steps: stepsFrom(args.steps, campaign.steps) } : {}),
  };
  const saved = saveCampaign(run.personId, next);
  if (!saved) throw new Refused('The campaign couldn’t be saved.');
  return { result: { changed: true, campaign: campaignLine(saved) }, summary: `Changed the campaign ${saved.name}` };
};

/** Starts a campaign for the person (its first email now, or at sendAt). Also run when the person approves. */
export async function startCampaignNow(personId: PersonId, agent: AgentRef, details: Record<string, string>): Promise<string> {
  const campaign = crmState().campaigns.find((c) => c.id === details.campaignId);
  if (!campaign) throw new Refused('The campaign isn’t there any more.');
  if (campaign.status !== 'draft') throw new Refused(`“${campaign.name}” has already started.`);
  if (!mailjetKeys()) throw new Refused('Campaigns go out through Mailjet, and there are no Mailjet keys in LiferOS on this device (Settings → Keys & connections).');
  if (!campaign.from.address) throw new Refused(`“${campaign.name}” has no sender address yet: the person chooses one in LiferOS (CRM → Campaigns).`);
  const later = details.sendAt ? Date.parse(details.sendAt) : NaN;
  const scheduled = Number.isFinite(later) && later > Date.now() + 60_000;
  const saved = asAgent(agent, () =>
    saveCampaign(personId, { ...campaign, ownerId: personId, status: scheduled ? 'scheduled' : 'running', sendAt: scheduled ? new Date(later).toISOString() : undefined, problem: undefined }),
  );
  if (!saved) throw new Refused('The campaign couldn’t be started.');
  if (scheduled) return `“${campaign.name}” goes out ${new Date(later).toISOString().slice(0, 16).replace('T', ' ')} (UTC).`;
  const done = await sendStep(personId, details.myName ?? '', saved.id, 0);
  const n = done ? campaignNumbers(done) : null;
  return n ? `Sent “${campaign.name}” to ${n.sent} ${n.sent === 1 ? 'person' : 'people'}${n.failed ? `; ${n.failed} couldn’t be sent` : ''}.` : `“${campaign.name}” is going out.`;
}

const startCampaign: Handler = async (run, args) => {
  const { campaign, space } = campaignFor(run, args.id);
  run.needEdit(space);
  if (campaign.status !== 'draft') throw new Refused(`“${campaign.name}” has already started.`);
  const how = run.crm.outward.sending ?? 'never';
  if (how === 'never') throw new Refused('This connection doesn’t send.');
  if (!mailjetKeys()) throw new Refused('Campaigns go out through Mailjet, and there are no Mailjet keys in LiferOS on this device (Settings → Keys & connections).');
  if (!campaign.from.address) throw new Refused(`“${campaign.name}” has no sender address yet: the person chooses one in LiferOS (CRM → Campaigns).`);
  const audience = audienceOf(run.s, campaign);
  if (audience.included.length === 0) throw new Refused('Nobody in its group may get it (see crm_get_campaign for who’s left out and why).');
  const sendAt = clean(args.sendAt, 40);
  if (sendAt && !Number.isFinite(Date.parse(sendAt))) throw new Refused('sendAt must be a date and time, e.g. 2026-10-12T09:00:00Z.');
  const details = { campaignId: campaign.id, ...(sendAt ? { sendAt } : {}), myName: run.personNameOf(run.personId) ?? '' };
  const people = `${audience.included.length} ${audience.included.length === 1 ? 'person' : 'people'}`;
  if (how === 'ask') {
    const first = campaign.steps[0]!;
    const asked = asAgent(run.agent, () =>
      requestApproval(
        run.personId,
        { spaceId: space.id },
        run.agent,
        { connectionId: run.c.id, action: 'start_campaign', to: people, subject: first.subject, text: `${htmlToText(first.html).slice(0, 2000)}${campaign.steps.length > 1 ? `\n\n…and ${campaign.steps.length - 1} follow-up${campaign.steps.length === 2 ? '' : 's'}.` : ''}`, details },
        `wants to send the campaign “${campaign.name}” to ${people}${sendAt ? ` on ${sendAt.slice(0, 16).replace('T', ' ')}` : ''}`,
      ),
    );
    const who = run.c.actsFor || 'The person';
    return {
      result: { started: false, waitingForApproval: true, requestId: asked.id, message: `${who} was asked to approve it in LiferOS. It goes out when they do; get_request tells what became of it. Don’t ask again.` },
      summary: `Asked to send the campaign ${campaign.name} (waiting for approval)`,
    };
  }
  const said = await startCampaignNow(run.personId, run.agent, details);
  return { result: { started: true, message: said }, summary: said };
};

const stopCampaign: Handler = (run, args) => {
  const { campaign, space } = campaignFor(run, args.id);
  run.needEdit(space);
  if (campaign.status !== 'running' && campaign.status !== 'scheduled') throw new Refused(`“${campaign.name}” isn’t going out (it’s ${campaign.status}).`);
  const saved = saveCampaign(run.personId, { ...campaign, status: 'stopped' });
  if (!saved) throw new Refused('The campaign couldn’t be stopped.');
  return { result: { stopped: true, id: campaign.id }, summary: `Stopped the campaign ${campaign.name}` };
};

const deleteCampaignTool: Handler = (run, args) => {
  const { campaign, space } = campaignFor(run, args.id);
  run.needEdit(space);
  deleteCampaign(run.personId, campaign.id);
  return { result: { deleted: true, id: campaign.id }, summary: `Deleted the campaign ${campaign.name}` };
};

// ---- Saved views -------------------------------------------------------------------------------------

const OPERATORS: FilterOperator[] = ['contains', 'not-contains', 'is', 'is-not', 'is-set', 'is-not-set', 'gt', 'lt', 'before', 'after', 'last-days', 'next-days'];

/** Filters the agent sent, checked against the record type's fields. */
export function filtersFrom(run: Run, spaceId: string, type: CrmRecordType, given: unknown): ViewFilter[] {
  if (given === undefined) return [];
  if (!Array.isArray(given)) throw new Refused('filters must be a list.');
  const space = run.space(spaceId);
  return (given as Record<string, unknown>[]).slice(0, 30).map((f) => {
    const field = clean(f?.field, 120);
    const op = clean(f?.op, 20) as FilterOperator;
    if (!fieldOf(type, field, space)) throw new Refused(`${TYPE_DEFS[type].label}s have no field “${field}”. crm_describe_fields lists them.`);
    if (!OPERATORS.includes(op)) throw new Refused(`“${op}” isn’t a filter. Use one of: ${OPERATORS.join(', ')}.`);
    return { field, op, ...(f?.value !== undefined && f.value !== null ? { value: String(f.value).slice(0, 200) } : {}) };
  });
}

function sortFrom(run: Run, spaceId: string, type: CrmRecordType, given: unknown): ViewSort[] | undefined {
  if (given === undefined) return undefined;
  if (!Array.isArray(given)) throw new Refused('sort must be a list.');
  const space = run.space(spaceId);
  return (given as Record<string, unknown>[]).slice(0, 5).map((st) => {
    const field = clean(st?.field, 120);
    if (field !== 'updatedAt' && field !== 'createdAt' && !fieldOf(type, field, space)) throw new Refused(`There’s no field “${field}” to sort by.`);
    return { field, dir: st?.dir === 'asc' ? 'asc' : 'desc' };
  });
}

const viewLine = (run: Run, v: CrmView) => ({
  id: v.id,
  name: v.name,
  type: v.recordType,
  layout: v.viewType,
  filters: v.filters,
  sort: v.sort,
  columns: v.columns,
  ...(v.groupBy ? { groupBy: v.groupBy } : {}),
  pinned: v.pinned,
  shared: v.shared,
  ...(v.ownerId === run.personId ? { mine: true } : { by: run.personNameOf(v.ownerId) }),
});

const listViews: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  const type = typeof args.type === 'string' && args.type in TYPE_DEFS ? (args.type as CrmRecordType) : undefined;
  const views = viewsFor(run.s, run.personId, space.id, type).filter((v) => run.may(v.recordType, 'read'));
  return { result: { views: views.map((v) => viewLine(run, v)) }, summary: `Listed ${views.length} saved views` };
};

const LAYOUTS: ViewType[] = ['list', 'kanban', 'group'];

const createView: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  const type = clean(args.type, 20) as CrmRecordType;
  if (!(type in TYPE_DEFS)) throw new Refused('type must be lead, deal, contact, organization or application.');
  run.need(type, 'read');
  const name = clean(args.name, 80);
  if (!name) throw new Refused('A view needs a name.');
  const base = defaultViewSettings(type);
  const now = nowIso();
  const columns = Array.isArray(args.columns) ? (args.columns as unknown[]).map((c) => clean(c, 120)).filter((c) => fieldOf(type, c, space)) : base.columns;
  const view: CrmView = {
    ...base,
    id: newId('view'),
    spaceId: space.id,
    recordType: type,
    ownerId: run.personId,
    name,
    filters: filtersFrom(run, space.id, type, args.filters),
    sort: sortFrom(run, space.id, type, args.sort) ?? base.sort,
    columns: columns.length ? columns : base.columns,
    viewType: LAYOUTS.includes(args.viewType as ViewType) ? (args.viewType as ViewType) : 'list',
    ...(clean(args.groupBy, 120) && fieldOf(type, clean(args.groupBy, 120), space) ? { groupBy: clean(args.groupBy, 120) } : {}),
    pinned: args.pinned === true,
    shared: args.shared === true,
    createdAt: now,
    updatedAt: now,
  };
  saveView(view);
  return { result: { created: true, view: viewLine(run, view) }, summary: `Saved the view ${name}` };
};

function myView(run: Run, id: unknown) {
  const view = run.s.views.find((v) => v.id === clean(id, 120));
  if (!view || !run.spaces().some((sp) => sp.id === view.spaceId) || (view.ownerId !== run.personId && !view.shared)) throw new Refused('There’s no saved view with that id that this connection may see. crm_list_views gives them.');
  if (view.ownerId !== run.personId) throw new Refused(`“${view.name}” is ${run.personNameOf(view.ownerId) ?? 'someone else'}’s view: only they change it.`);
  return view;
}

const updateView: Handler = (run, args) => {
  const view = myView(run, args.id);
  const type = view.recordType;
  const space = run.space(view.spaceId);
  const columns = Array.isArray(args.columns) ? (args.columns as unknown[]).map((c) => clean(c, 120)).filter((c) => fieldOf(type, c, space)) : undefined;
  const next: CrmView = {
    ...view,
    ...(clean(args.name, 80) ? { name: clean(args.name, 80) } : {}),
    ...(args.filters !== undefined ? { filters: filtersFrom(run, view.spaceId, type, args.filters) } : {}),
    ...(args.sort !== undefined ? { sort: sortFrom(run, view.spaceId, type, args.sort)! } : {}),
    ...(columns?.length ? { columns } : {}),
    ...(LAYOUTS.includes(args.viewType as ViewType) ? { viewType: args.viewType as ViewType } : {}),
    ...(clean(args.groupBy, 120) && fieldOf(type, clean(args.groupBy, 120), space) ? { groupBy: clean(args.groupBy, 120) } : {}),
    ...(typeof args.pinned === 'boolean' ? { pinned: args.pinned } : {}),
    ...(typeof args.shared === 'boolean' ? { shared: args.shared } : {}),
  };
  saveView(next);
  return { result: { changed: true, view: viewLine(run, next) }, summary: `Changed the view ${next.name}` };
};

const deleteViewTool: Handler = (run, args) => {
  const view = myView(run, args.id);
  deleteView(view.id);
  return { result: { deleted: true, id: view.id }, summary: `Deleted the view ${view.name}` };
};

// ---- Dashboard and notifications ---------------------------------------------------------------------

const dashboard: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  const range: RangeId = RANGES.some((r) => r.id === args.range) ? (args.range as RangeId) : '30d';
  const label = RANGES.find((r) => r.id === range)!.label;
  const visible = run.s.records.filter((r) => r.spaceId === space.id && run.may(r.type, 'read'));
  if (space.kind === 'jobs') {
    const applications = visible.filter((r) => r.type === 'application') as Parameters<typeof computeJobInsights>[0]['applications'];
    const insights = computeJobInsights({ space, applications, activities: run.s.activities.filter((a) => a.spaceId === space.id), profile: jobProfileOf(space), range });
    return { result: { space: space.name, kind: 'job search', range: label, ...insights }, summary: `Read the job search numbers of ${space.name}` };
  }
  const data = computeDashboard({
    space,
    records: visible,
    tasks: run.s.tasks.filter((t) => t.spaceId === space.id),
    range,
    ownerId: args.mine === true ? run.personId : null,
    nameOf: (pid) => run.personNameOf(pid) ?? 'Someone',
  });
  return { result: { space: space.name, kind: 'sales', currency: space.currency, range: label, ...(args.mine === true ? { only: 'the person’s own records' } : {}), ...data }, summary: `Read the dashboard of ${space.name}` };
};

const listNotifications: Handler = (run, args) => {
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
  const spaces = new Set(run.spaces().map((sp) => sp.id));
  const list = notificationsFor(run.s, run.personId).filter((n) => spaces.has(n.spaceId) && (!args.unreadOnly || !n.readAt));
  return {
    result: {
      unread: list.filter((n) => !n.readAt).length,
      notifications: list.slice(0, limit).map((n) => {
        const record = n.recordId ? run.s.records.find((r) => r.id === n.recordId) : undefined;
        const from = n.agent ? n.agent.name : run.personNameOf(n.actorId) ?? (n.actorId === 'career-coach' ? 'The Career coach' : 'LiferOS');
        return {
          id: n.id,
          kind: n.kind,
          from,
          what: n.text,
          ...(n.excerpt ? { excerpt: n.excerpt } : {}),
          at: n.at.slice(0, 16).replace('T', ' '),
          read: Boolean(n.readAt),
          ...(record ? { record: { id: record.id, name: recordTitle(record) } } : {}),
          ...(n.approval ? { request: { state: n.approval.state, to: n.approval.to } } : {}),
        };
      }),
    },
    summary: `Read ${Math.min(limit, list.length)} notifications`,
  };
};

const markRead: Handler = (run, args) => {
  const ids = Array.isArray(args.ids) ? (args.ids as unknown[]).map((x) => clean(x, 120)).filter(Boolean) : undefined;
  const before = run.s.notifications.filter((n) => n.personId === run.personId && !n.readAt && (!ids || ids.includes(n.id))).length;
  markNotificationsRead(run.personId, ids);
  return { result: { marked: before }, summary: `Marked ${before} notifications read` };
};

export const MARKETING_HANDLERS: Record<string, Handler> = {
  crm_list_templates: listTemplates,
  crm_get_template: getTemplate,
  crm_fill_template: fillTemplateTool,
  crm_create_template: createTemplate,
  crm_update_template: updateTemplate,
  crm_delete_template: deleteTemplate,
  crm_list_campaigns: listCampaigns,
  crm_get_campaign: getCampaign,
  crm_create_campaign: createCampaign,
  crm_update_campaign: updateCampaign,
  crm_start_campaign: startCampaign,
  crm_stop_campaign: stopCampaign,
  crm_delete_campaign: deleteCampaignTool,
  crm_list_views: listViews,
  crm_create_view: createView,
  crm_update_view: updateView,
  crm_delete_view: deleteViewTool,
  crm_dashboard: dashboard,
  crm_list_notifications: listNotifications,
  crm_mark_notifications_read: markRead,
};

