import type { AssignmentRule, CrmRecordType, CrmSpace, CustomFieldDef, CustomFieldKind, ReplyTargets, StatusColor, StatusOption, WorkingDay } from '../../../types/crm';
import {
  asAgent,
  canCustomiseSpace,
  canEditSpace,
  customFieldUse,
  deleteCustomField,
  newId,
  nowIso,
  saveAssignmentRules,
  saveCustomField,
  saveLayout,
  saveReplyTargets,
  saveSpaceList,
  saveStatuses,
} from '../../crm/store';
import { RECORD_TYPES as TYPE_DEFS, fieldsOf, statusesOf } from '../../crm/schema';
import { Refused, clean } from '../shared';
import type { Run } from '../crmRun';
import type { Handler } from './records';
import { filtersFrom } from './marketing';

/**
 * The CRM's tools for how a space is set up (tools/crmMore.mjs, CRM → Customise): its own fields, stages,
 * lists, page layouts, assignment rules and reply targets. They change the space for everyone in it, so only its
 * owner and admins may change them, and the connection needs the space settings right (Full by default).
 */

const KINDS: CustomFieldKind[] = ['text', 'longText', 'number', 'money', 'date', 'choice', 'tags', 'yesNo', 'email', 'phone', 'url', 'person', 'record'];
const COLORS: StatusColor[] = ['gray', 'blue', 'indigo', 'purple', 'teal', 'green', 'amber', 'orange', 'red', 'pink'];
const OUTCOME_COLOR: Record<StatusOption['outcome'], StatusColor> = { open: 'blue', won: 'green', lost: 'red' };

/** A space this connection may set up: in its spaces, and the person owns or administers it. */
function setupSpace(run: Run, spaceId: unknown): CrmSpace {
  const space = run.space(spaceId);
  if (!canCustomiseSpace(space, run.personId)) throw new Refused(`Only the owner of “${space.name}” and its admins can change how it’s set up.`);
  return space;
}

const typesOf = (space: CrmSpace): CrmRecordType[] => (space.kind === 'jobs' ? ['application', 'organization', 'contact'] : ['lead', 'deal', 'contact', 'organization']);

const getSettings: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  const types = typesOf(space).filter((t) => run.may(t, 'read'));
  const stageTypes = (space.kind === 'jobs' ? ['application'] : ['lead', 'deal']) as ('lead' | 'deal' | 'application')[];
  const names = (ids: string[]) => ids.map((pid) => run.personNameOf(pid) ?? 'Someone');
  return {
    result: {
      space: space.name,
      youMayChangeIt: canCustomiseSpace(space, run.personId),
      fields: (space.customFields ?? []).filter((f) => types.includes(f.type)).map((f) => ({ id: f.id, type: f.type, key: `custom.${f.id}`, label: f.label, kind: f.kind, ...(f.choices ? { choices: f.choices } : {}), ...(f.linkTo ? { linkTo: f.linkTo } : {}), ...(f.onAdd ? { askedWhenAdded: true } : {}) })),
      stages: Object.fromEntries(stageTypes.map((t) => [t, statusesOf(space, t).map((st) => ({ id: st.id, label: st.label, outcome: st.outcome, color: st.color, ...(st.probability !== undefined ? { probability: st.probability } : {}) }))])),
      lists: { sources: space.sources, industries: space.industries, lostReasons: space.lostReasons },
      layouts: Object.fromEntries(Object.entries(space.layouts ?? {}).filter(([t]) => types.includes(t as CrmRecordType)).map(([t, l]) => [t, { sections: l!.panel, hidden: l!.hidden ?? [] }])),
      assignmentRules: (space.assignmentRules ?? []).map((r) => ({ name: r.name, type: r.type, conditions: r.conditions, people: names(r.people), how: r.how, on: r.on })),
      replyTargets: space.replyTargets ? { on: space.replyTargets.on, hours: space.replyTargets.hours, week: space.replyTargets.week, holidays: space.replyTargets.holidays } : { on: false },
      products: (space.products ?? []).map((p) => ({ name: p.name, unitPrice: p.unitPrice, currency: p.currency })),
    },
    summary: `Read how ${space.name} is set up`,
  };
};

const saveField: Handler = (run, args) => {
  const space = setupSpace(run, args.spaceId);
  const given = (args.field ?? {}) as Record<string, unknown>;
  const type = clean(given.type, 20) as CrmRecordType;
  if (!(type in TYPE_DEFS) || !typesOf(space).includes(type)) throw new Refused(`This space’s record types are ${typesOf(space).join(', ')}.`);
  const kind = clean(given.kind, 20) as CustomFieldKind;
  if (!KINDS.includes(kind)) throw new Refused(`kind must be one of: ${KINDS.join(', ')}.`);
  const label = clean(given.label, 80);
  if (!label) throw new Refused('A field needs a label.');
  const existing = given.id ? space.customFields?.find((f) => f.id === clean(given.id, 120)) : undefined;
  if (given.id && !existing) throw new Refused('There’s no field with that id in this space (crm_get_space_settings lists them).');
  const choices = kind === 'choice' ? (Array.isArray(given.choices) ? (given.choices as unknown[]).map((c) => clean(c, 80)).filter(Boolean) : existing?.choices ?? []) : undefined;
  if (kind === 'choice' && !choices?.length) throw new Refused('A choice field needs its choices.');
  const linkTo = kind === 'record' ? (clean(given.linkTo, 20) as CrmRecordType) : undefined;
  if (kind === 'record' && !(linkTo && linkTo in TYPE_DEFS)) throw new Refused('A record field needs linkTo: lead, deal, contact, organization or application.');
  const field: CustomFieldDef = { id: existing?.id ?? newId('field'), type, label, kind, ...(choices ? { choices } : {}), ...(linkTo ? { linkTo } : {}), ...(given.onAdd === true ? { onAdd: true } : {}), createdAt: existing?.createdAt ?? nowIso() };
  const renames = args.renames && typeof args.renames === 'object' ? Object.fromEntries(Object.entries(args.renames as Record<string, unknown>).map(([from, to]) => [clean(from, 80), clean(to, 80)])) : {};
  asAgent(run.agent, () => saveCustomField(run.personId, space.id, field, renames));
  return { result: { saved: true, field: { id: field.id, key: `custom.${field.id}`, label, kind } }, summary: `${existing ? 'Changed' : 'Added'} the field ${label} (${TYPE_DEFS[type].pluralLabel.toLowerCase()})` };
};

const deleteField: Handler = (run, args) => {
  const space = setupSpace(run, args.spaceId);
  const field = space.customFields?.find((f) => f.id === clean(args.fieldId, 120));
  if (!field) throw new Refused('There’s no field with that id in this space (crm_get_space_settings lists them).');
  const had = customFieldUse(run.s, space.id, field);
  deleteCustomField(run.personId, space.id, field.id);
  return { result: { deleted: true, recordsThatHadAValue: had }, summary: `Deleted the field ${field.label} (${had} records had a value)` };
};

const setStages: Handler = (run, args) => {
  const space = setupSpace(run, args.spaceId);
  const type = clean(args.type, 20) as 'lead' | 'deal' | 'application';
  if (!(space.kind === 'jobs' ? ['application'] : ['lead', 'deal']).includes(type)) throw new Refused(space.kind === 'jobs' ? 'A job search’s stages are its applications’.' : 'type must be lead or deal.');
  if (!Array.isArray(args.stages) || args.stages.length === 0) throw new Refused('stages must be a list, with at least one open stage.');
  const before = statusesOf(space, type);
  const taken = new Set<string>();
  const list: StatusOption[] = (args.stages as Record<string, unknown>[]).slice(0, 30).map((st) => {
    const label = clean(st?.label, 60);
    const outcome = st?.outcome === 'won' || st?.outcome === 'lost' ? st.outcome : 'open';
    if (!label) throw new Refused('Every stage needs a label.');
    const kept = clean(st?.id, 120) && before.some((b) => b.id === clean(st?.id, 120)) ? clean(st?.id, 120) : undefined;
    const id = kept ?? before.find((b) => b.label.toLowerCase() === label.toLowerCase() && !taken.has(b.id))?.id ?? newId('stage');
    taken.add(id);
    const color = COLORS.includes(st?.color as StatusColor) ? (st.color as StatusColor) : (before.find((b) => b.id === id)?.color ?? OUTCOME_COLOR[outcome]);
    const probability = type === 'deal' && st?.probability !== undefined && Number.isFinite(Number(st.probability)) ? Math.min(100, Math.max(0, Number(st.probability))) : before.find((b) => b.id === id)?.probability;
    return { id, label, color, outcome, ...(probability !== undefined ? { probability } : {}) };
  });
  if (!list.some((st) => st.outcome === 'open')) throw new Refused('At least one stage must be open.');
  const kept = new Set(list.map((st) => st.id));
  const removed = before.filter((b) => !kept.has(b.id));
  const moves: Record<string, string> = {};
  for (const b of removed) {
    const to = clean((args.moves as Record<string, unknown> | undefined)?.[b.id], 120);
    if (to && kept.has(to)) moves[b.id] = to;
  }
  asAgent(run.agent, () => saveStatuses(run.personId, space.id, type, list, moves, run.people));
  return {
    result: { saved: true, stages: list.map((st) => ({ id: st.id, label: st.label, outcome: st.outcome })), ...(removed.length ? { removed: removed.map((r) => r.label), recordsMovedTo: Object.fromEntries(removed.map((r) => [r.label, list.find((st) => st.id === (moves[r.id] ?? ''))?.label ?? list.find((st) => st.outcome === 'open')!.label])) } : {}) },
    summary: `Set the ${type} stages of ${space.name}`,
  };
};

const setList: Handler = (run, args) => {
  const space = setupSpace(run, args.spaceId);
  const list = args.list === 'sources' || args.list === 'industries' || args.list === 'lostReasons' ? args.list : null;
  if (!list) throw new Refused('list must be sources, industries or lostReasons.');
  if (!Array.isArray(args.values)) throw new Refused('values must be a list.');
  const values = (args.values as unknown[]).map((v) => clean(v, 80)).filter(Boolean).slice(0, 200);
  const renames = args.renames && typeof args.renames === 'object' ? Object.fromEntries(Object.entries(args.renames as Record<string, unknown>).map(([from, to]) => [clean(from, 80), clean(to, 80)])) : {};
  asAgent(run.agent, () => saveSpaceList(run.personId, space.id, list, values, renames));
  return { result: { saved: true, list, values }, summary: `Set the ${list === 'lostReasons' ? 'lost reasons' : list} of ${space.name}` };
};

const setLayout: Handler = (run, args) => {
  const space = setupSpace(run, args.spaceId);
  const type = clean(args.type, 20) as CrmRecordType;
  if (!(type in TYPE_DEFS) || !typesOf(space).includes(type)) throw new Refused(`This space’s record types are ${typesOf(space).join(', ')}.`);
  if (args.sections === null) {
    saveLayout(run.personId, space.id, type, null);
    return { result: { saved: true, layout: 'the usual one' }, summary: `Put the ${type} page of ${space.name} back to its usual layout` };
  }
  if (!Array.isArray(args.sections)) throw new Refused('sections must be a list of {title, fields}, or null for the usual layout.');
  const keys = new Set(fieldsOf(space, type).map((f) => f.key));
  const unknown: string[] = [];
  const pick = (list: unknown) => (Array.isArray(list) ? (list as unknown[]).map((k) => clean(k, 120)).filter((k) => (keys.has(k) ? true : (unknown.push(k), false))) : []);
  const panel = (args.sections as Record<string, unknown>[]).slice(0, 20).map((sec) => ({ title: clean(sec?.title, 60) || 'Details', fields: pick(sec?.fields) }));
  const hidden = pick(args.hidden);
  if (unknown.length) throw new Refused(`${TYPE_DEFS[type].label}s have no field ${unknown.map((k) => `“${k}”`).join(', ')}. crm_describe_fields lists them.`);
  saveLayout(run.personId, space.id, type, { panel, hidden });
  return { result: { saved: true, sections: panel.length }, summary: `Arranged the ${type} page of ${space.name}` };
};

const setRules: Handler = (run, args) => {
  const space = setupSpace(run, args.spaceId);
  if (space.kind === 'jobs') throw new Refused('Assignment rules are for sales spaces.');
  if (!Array.isArray(args.rules)) throw new Refused('rules must be a list.');
  const editors = [space.ownerId, ...space.members.map((m) => m.personId)].filter((pid) => canEditSpace(space, pid));
  const rules: AssignmentRule[] = (args.rules as Record<string, unknown>[]).slice(0, 20).map((r, i) => {
    const type = r?.type === 'deal' ? 'deal' : 'lead';
    const people = (Array.isArray(r?.people) ? (r.people as unknown[]) : []).map((who) => {
      const wanted = clean(who, 120).toLowerCase();
      const pid = wanted === 'me' ? run.personId : editors.find((e) => e.toLowerCase() === wanted || (run.personNameOf(e) ?? '').toLowerCase().startsWith(wanted));
      if (!pid) throw new Refused(`“${clean(who, 60)}” can’t change this space, so new records can’t go to them.`);
      return pid;
    });
    if (people.length === 0) throw new Refused(`Rule ${i + 1} needs the people who take the records.`);
    return {
      id: newId('rule'),
      name: clean(r?.name, 80) || `Rule ${i + 1}`,
      type,
      conditions: filtersFrom(run, space.id, type, r?.conditions),
      people: [...new Set(people)],
      how: r?.how === 'fewest' ? 'fewest' : 'turns',
      on: r?.on !== false,
    };
  });
  asAgent(run.agent, () => saveAssignmentRules(run.personId, space.id, rules));
  return { result: { saved: true, rules: rules.length }, summary: `Set ${rules.length} assignment rules in ${space.name}` };
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const setReplyTargets: Handler = (run, args) => {
  const space = setupSpace(run, args.spaceId);
  if (space.kind === 'jobs') throw new Refused('Reply targets are for sales spaces.');
  const was = space.replyTargets;
  const office: WorkingDay = { start: '09:00', end: '17:00' };
  let week: WorkingDay[] = was?.week ?? [null, office, office, office, office, office, null];
  if (args.week !== undefined) {
    if (!Array.isArray(args.week) || args.week.length !== 7) throw new Refused('week must have 7 days, Sunday first (null for a day off).');
    week = (args.week as unknown[]).map((d) => {
      if (d === null) return null;
      const start = clean((d as { start?: unknown }).start, 5);
      const end = clean((d as { end?: unknown }).end, 5);
      if (!TIME.test(start) || !TIME.test(end) || start >= end) throw new Refused('Working times are written 09:00 to 17:00 (24-hour, the end after the start).');
      return { start, end };
    });
  }
  const holidays = Array.isArray(args.holidays)
    ? (args.holidays as Record<string, unknown>[]).slice(0, 60).map((h) => {
        const date = clean(h?.date, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Refused('Holidays are written YYYY-MM-DD.');
        return { date, name: clean(h?.name, 80) };
      })
    : (was?.holidays ?? []);
  const hours = args.hours === undefined ? (was?.hours ?? 4) : Number(args.hours);
  if (!Number.isFinite(hours) || hours < 0.25) throw new Refused('hours must be a number of working hours (at least 0.25).');
  const targets: ReplyTargets = { on: args.on === true, hours, week, holidays, since: was?.since ?? nowIso() };
  asAgent(run.agent, () => saveReplyTargets(run.personId, space.id, targets));
  return { result: { saved: true, on: targets.on, hours: targets.hours }, summary: `Reply targets of ${space.name}: ${targets.on ? `${targets.hours} working hours` : 'off'}` };
};

export const SETUP_HANDLERS: Record<string, Handler> = {
  crm_get_space_settings: getSettings,
  crm_save_custom_field: saveField,
  crm_delete_custom_field: deleteField,
  crm_set_stages: setStages,
  crm_set_list: setList,
  crm_set_layout: setLayout,
  crm_set_assignment_rules: setRules,
  crm_set_reply_targets: setReplyTargets,
};
