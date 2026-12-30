import type { CrmRecord, CrmRecordType, CrmSpace, CustomFieldDef, CustomFieldKind, CustomFieldValue, EmployeeRange, JobProfile, SpaceKind, StatusOption } from '../../types/crm';
import { activeRegion } from '../region';

/**
 * The record engine's metadata: what each record type is called, which fields
 * it has and how each is shown. Lists (and, later, forms, filters and the
 * record page) are drawn from this, so one generic view serves every type.
 */

export type FieldKind =
  | 'text'
  | 'longText'
  | 'email'
  | 'phone'
  | 'url'
  | 'number'
  | 'year'
  | 'tags'
  | 'products'
  | 'money'
  | 'percent'
  | 'date'
  | 'datetime'
  | 'status'
  | 'option'
  | 'employees'
  | 'temperature'
  | 'person'
  | 'people'
  | 'link'
  | 'location'
  /** A 0–100 match score, shown as a small meter. */
  | 'match';

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  /** For `link`: which record type the id points at. */
  linkTo?: CrmRecordType;
  /** For `option`: which of the space's editable lists offers the choices. */
  optionsFrom?: 'sources' | 'industries' | 'lostReasons';
  /** For `option`: a fixed list of choices (value stored, label shown). */
  options?: { value: string; label: string }[];
  /** Right-align numbers and money in lists. */
  numeric?: boolean;
  /** Set by LiferOS (timestamps, links made by conversion); shown but not edited by hand. */
  readOnly?: boolean;
  /** Added by the space (Customise → Fields): its id in the records' `custom` bag. */
  customId?: string;
}

export interface RecordTypeDef {
  type: CrmRecordType;
  label: string;
  pluralLabel: string;
  /** One line saying what this list is, in plain words. */
  description: string;
  fields: FieldDef[];
  /** Default list columns, in order (the first is the record's name). */
  listColumns: string[];
}

const F = (key: string, label: string, kind: FieldKind, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind, ...extra });

export const WORK_MODES: { value: string; label: string }[] = [
  { value: 'remote', label: 'Remote' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'onsite', label: 'On site' },
];

export const SALARY_PERIODS: { value: string; label: string }[] = [
  { value: 'year', label: 'Per year' },
  { value: 'month', label: 'Per month' },
  { value: 'day', label: 'Per day' },
  { value: 'hour', label: 'Per hour' },
];

/** May this person get campaign emails (CrmCampaign)? Unset: not asked. */
export const MARKETING_OPTIONS: { value: string; label: string }[] = [
  { value: 'agreed', label: 'Agreed' },
  { value: 'business', label: 'Business contact' },
  { value: 'unsubscribed', label: 'Unsubscribed' },
];
const MARKETING: FieldDef[] = [
  F('marketing', 'Campaign emails', 'option', { options: MARKETING_OPTIONS }),
  F('marketingNote', 'How they agreed', 'text'),
];

const COMMON: FieldDef[] = [
  F('ownerId', 'Owner', 'person'),
  F('assignedTo', 'Assigned to', 'people'),
  F('createdAt', 'Created', 'datetime', { readOnly: true }),
  F('updatedAt', 'Last changed', 'datetime', { readOnly: true }),
];

export const RECORD_TYPES: Record<CrmRecordType, RecordTypeDef> = {
  lead: {
    type: 'lead',
    label: 'Lead',
    pluralLabel: 'Leads',
    description: 'People and companies who might become customers',
    fields: [
      F('name', 'Name', 'text', { readOnly: true }),
      F('firstName', 'First name', 'text'),
      F('lastName', 'Last name', 'text'),
      F('organizationName', 'Company', 'text'),
      F('jobTitle', 'Job title', 'text'),
      F('email', 'Email', 'email'),
      F('phone', 'Phone', 'phone'),
      F('status', 'Status', 'status'),
      F('temperature', 'Interest', 'temperature'),
      F('source', 'Source', 'option', { optionsFrom: 'sources' }),
      F('industry', 'Industry', 'option', { optionsFrom: 'industries' }),
      F('employees', 'Company size', 'employees'),
      F('website', 'Website', 'url'),
      F('location', 'Location', 'location'),
      F('lostReason', 'Lost reason', 'option', { optionsFrom: 'lostReasons' }),
      F('lostNote', 'Why it was lost', 'longText'),
      F('convertedDealId', 'Converted to deal', 'link', { linkTo: 'deal', readOnly: true }),
      ...MARKETING,
      ...COMMON,
    ],
    listColumns: ['name', 'organizationName', 'status', 'temperature', 'email', 'source', 'ownerId', 'updatedAt'],
  },
  deal: {
    type: 'deal',
    label: 'Deal',
    pluralLabel: 'Deals',
    description: 'Opportunities you are working to win',
    fields: [
      F('name', 'Deal', 'text'),
      F('organizationId', 'Organization', 'link', { linkTo: 'organization' }),
      F('status', 'Stage', 'status'),
      F('value', 'Value', 'money', { numeric: true }),
      F('probability', 'Chance to win', 'percent', { numeric: true }),
      F('expectedCloseDate', 'Expected close', 'date'),
      F('nextStep', 'Next step', 'text'),
      F('source', 'Source', 'option', { optionsFrom: 'sources' }),
      F('products', 'Products', 'products', { readOnly: true }),
      F('lostReason', 'Lost reason', 'option', { optionsFrom: 'lostReasons' }),
      F('lostNote', 'Why it was lost', 'longText'),
      F('closedAt', 'Closed', 'datetime', { readOnly: true }),
      F('leadId', 'From lead', 'link', { linkTo: 'lead', readOnly: true }),
      ...COMMON,
    ],
    listColumns: ['name', 'organizationId', 'status', 'value', 'probability', 'expectedCloseDate', 'ownerId', 'updatedAt'],
  },
  contact: {
    type: 'contact',
    label: 'Contact',
    pluralLabel: 'Contacts',
    description: 'The people you deal with',
    fields: [
      F('name', 'Name', 'text', { readOnly: true }),
      F('firstName', 'First name', 'text'),
      F('lastName', 'Last name', 'text'),
      F('jobTitle', 'Job title', 'text'),
      F('organizationId', 'Organization', 'link', { linkTo: 'organization' }),
      F('email', 'Email', 'email'),
      F('phone', 'Phone', 'phone'),
      F('mobile', 'Mobile', 'phone'),
      F('linkedin', 'LinkedIn', 'url'),
      F('location', 'Location', 'location'),
      ...MARKETING,
      ...COMMON,
    ],
    listColumns: ['name', 'jobTitle', 'organizationId', 'email', 'phone', 'location', 'updatedAt'],
  },
  organization: {
    type: 'organization',
    label: 'Organization',
    pluralLabel: 'Organizations',
    description: 'The companies behind your leads, contacts and deals',
    fields: [
      F('name', 'Name', 'text'),
      F('domain', 'Website', 'url'),
      F('industry', 'Main industry', 'option', { optionsFrom: 'industries' }),
      F('industries', 'Industries', 'tags'),
      F('keywords', 'Keywords', 'tags'),
      F('foundedYear', 'Founding year', 'year', { numeric: true }),
      F('employeeCount', 'Number of employees', 'number', { numeric: true }),
      F('employees', 'Company size', 'employees'),
      F('annualRevenue', 'Annual revenue', 'money', { numeric: true }),
      F('parentOrganizationId', 'Part of', 'link', { linkTo: 'organization' }),
      F('location', 'Headquarters', 'location'),
      F('phone', 'Phone', 'phone'),
      F('linkedin', 'LinkedIn', 'url'),
      F('description', 'Description', 'longText'),
      ...COMMON,
    ],
    listColumns: ['name', 'domain', 'industry', 'employees', 'annualRevenue', 'location', 'updatedAt'],
  },
  application: {
    type: 'application',
    label: 'Application',
    pluralLabel: 'Applications',
    description: 'Jobs you’re interested in, from first look to offer',
    fields: [
      F('title', 'Role', 'text'),
      F('organizationId', 'Company', 'link', { linkTo: 'organization' }),
      F('status', 'Stage', 'status'),
      F('matchScore', 'Match', 'match', { numeric: true, readOnly: true }),
      F('workMode', 'Work', 'option', { options: WORK_MODES }),
      F('location', 'Location', 'location'),
      F('salaryMin', 'Salary from', 'money', { numeric: true }),
      F('salaryMax', 'Salary up to', 'money', { numeric: true }),
      F('salaryPeriod', 'Paid', 'option', { options: SALARY_PERIODS }),
      F('jobUrl', 'Job posting', 'url'),
      F('deadline', 'Apply by', 'date'),
      F('appliedAt', 'Applied on', 'date'),
      F('nextStep', 'Next step', 'text'),
      F('source', 'Found via', 'option', { optionsFrom: 'sources' }),
      F('skills', 'Skills asked for', 'tags'),
      F('description', 'Job description', 'longText'),
      F('postedAt', 'Posted', 'date'),
      F('lostReason', 'Why it ended', 'option', { optionsFrom: 'lostReasons' }),
      F('lostNote', 'What happened', 'longText'),
      F('closedAt', 'Closed', 'datetime', { readOnly: true }),
      ...COMMON,
    ],
    listColumns: ['title', 'organizationId', 'status', 'matchScore', 'workMode', 'location', 'deadline', 'updatedAt'],
  },
};

/** Sales spaces' record types, in sidebar order. */
export const RECORD_TYPE_ORDER: CrmRecordType[] = ['lead', 'deal', 'contact', 'organization'];

/** The record types each kind of space works with, in sidebar order. */
export const SPACE_RECORD_TYPES: Record<SpaceKind, CrmRecordType[]> = {
  sales: RECORD_TYPE_ORDER,
  jobs: ['application', 'organization', 'contact'],
};

export const spaceKind = (space: CrmSpace): SpaceKind => space.kind ?? 'sales';

export function recordTypesFor(space: CrmSpace): CrmRecordType[] {
  return SPACE_RECORD_TYPES[spaceKind(space)];
}

// ---- Fields a space adds (Customise → Fields) ------------------------------------

/** A custom field's key, wherever fields are named by key (views, filters, the record page). */
export const CUSTOM_PREFIX = 'custom.';
export const isCustomKey = (key: string) => key.startsWith(CUSTOM_PREFIX);
export const customKey = (def: Pick<CustomFieldDef, 'id'>) => `${CUSTOM_PREFIX}${def.id}`;

/** Yes / No, kept as the words' values (a field that's never been answered stays empty). */
export const YES_NO: { value: string; label: string }[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

/** The kinds of field a person can add, in the order they're offered, with what each is for. */
export const CUSTOM_KINDS: { kind: CustomFieldKind; label: string; hint: string }[] = [
  { kind: 'text', label: 'Text', hint: 'A short line, like a reference number' },
  { kind: 'longText', label: 'Long text', hint: 'Notes over several lines' },
  { kind: 'number', label: 'Number', hint: 'A count or a score' },
  { kind: 'money', label: 'Money', hint: 'An amount in a currency' },
  { kind: 'date', label: 'Date', hint: 'A day, like a renewal date' },
  { kind: 'choice', label: 'Choice', hint: 'One of a list you set' },
  { kind: 'tags', label: 'Tags', hint: 'Several words or phrases' },
  { kind: 'yesNo', label: 'Yes or no', hint: 'A question answered yes or no' },
  { kind: 'email', label: 'Email address', hint: 'Another address to write to' },
  { kind: 'phone', label: 'Phone number', hint: 'Another number to call' },
  { kind: 'url', label: 'Web address', hint: 'A link' },
  { kind: 'person', label: 'Person', hint: 'Someone in this space' },
  { kind: 'record', label: 'Linked record', hint: 'A lead, deal, contact or organization' },
];

const CUSTOM_FIELD_KINDS: Record<CustomFieldKind, FieldKind> = {
  text: 'text',
  longText: 'longText',
  number: 'number',
  money: 'money',
  date: 'date',
  choice: 'option',
  tags: 'tags',
  yesNo: 'option',
  email: 'email',
  phone: 'phone',
  url: 'url',
  person: 'person',
  record: 'link',
};

// The same definition gives the same field, so lists and memos keep their identity.
const customFieldCache = new WeakMap<CustomFieldDef, FieldDef>();

/** A custom field as the record engine knows fields. */
export function customFieldDef(def: CustomFieldDef): FieldDef {
  let field = customFieldCache.get(def);
  if (!field) {
    const kind = CUSTOM_FIELD_KINDS[def.kind] ?? 'text';
    field = {
      key: customKey(def),
      label: def.label,
      kind,
      customId: def.id,
      ...(def.kind === 'choice' ? { options: (def.choices ?? []).map((c) => ({ value: c, label: c })) } : {}),
      ...(def.kind === 'yesNo' ? { options: YES_NO } : {}),
      ...(def.kind === 'record' ? { linkTo: def.linkTo ?? 'contact' } : {}),
      ...(kind === 'number' || kind === 'money' ? { numeric: true } : {}),
    };
    customFieldCache.set(def, field);
  }
  return field;
}

/** The fields a space added to a record type, in their order. */
export const customFieldsOf = (space: CrmSpace | undefined, type: CrmRecordType): CustomFieldDef[] => (space?.customFields ?? []).filter((f) => f.type === type);

/** Every field of a record type in a space: the built-in ones, then the space's own. */
export function fieldsOf(space: CrmSpace | undefined, type: CrmRecordType): FieldDef[] {
  const custom = customFieldsOf(space, type);
  return custom.length ? [...RECORD_TYPES[type].fields, ...custom.map(customFieldDef)] : RECORD_TYPES[type].fields;
}

/** A field by its key; custom fields need the space they belong to. */
export function fieldOf(type: CrmRecordType, key: string, space?: CrmSpace): FieldDef | undefined {
  if (isCustomKey(key)) {
    const def = space?.customFields?.find((f) => f.type === type && customKey(f) === key);
    return def ? customFieldDef(def) : undefined;
  }
  return RECORD_TYPES[type].fields.find((f) => f.key === key);
}

/** The change that sets one field on a record (custom fields go in its `custom` bag; empty clears). */
export function fieldPatch(record: CrmRecord, key: string, value: unknown): Partial<CrmRecord> {
  if (!isCustomKey(key)) return { [key]: value } as Partial<CrmRecord>;
  const id = key.slice(CUSTOM_PREFIX.length);
  const custom = { ...(record.custom ?? {}) };
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) delete custom[id];
  else custom[id] = value as CustomFieldValue;
  return { custom } as Partial<CrmRecord>;
}

/**
 * The record page's side panel in a space: its layout (Customise → Layouts) or
 * the usual one, with the space's fields that aren't placed or hidden under
 * "More details" (so a new field always shows somewhere).
 */
export function panelSections(space: CrmSpace | undefined, type: CrmRecordType): { title: string; fields: string[] }[] {
  const layout = space?.layouts?.[type];
  const sections = (layout?.panel ?? PANEL_SECTIONS[type]).map((s) => ({ title: s.title, fields: s.fields.filter((key) => fieldOf(type, key, space)) }));
  const placed = new Set(sections.flatMap((s) => s.fields));
  const hidden = new Set(layout?.hidden ?? []);
  const rest = customFieldsOf(space, type)
    .map(customKey)
    .filter((key) => !placed.has(key) && !hidden.has(key));
  return rest.length ? [...sections, { title: 'More details', fields: rest }] : sections;
}

/** The fields a record page's side panel can show (not a person's name made from its parts, nor "Last changed"). */
export function placeableFields(space: CrmSpace | undefined, type: CrmRecordType): FieldDef[] {
  return fieldsOf(space, type).filter((f) => !(f.key === 'name' && f.readOnly) && f.key !== 'updatedAt');
}

/** Fields that make good groups and Kanban columns in a space: the built-in ones, then its own choices, yes/no and people. */
export function groupableFields(space: CrmSpace | undefined, type: CrmRecordType): string[] {
  return [...GROUPABLE_FIELDS[type], ...customFieldsOf(space, type).filter((f) => f.kind === 'choice' || f.kind === 'yesNo' || f.kind === 'person').map(customKey)];
}

/** Fields that make good groups and Kanban columns for each type (first is the default). */
export const GROUPABLE_FIELDS: Record<CrmRecordType, string[]> = {
  lead: ['status', 'temperature', 'source', 'industry', 'ownerId'],
  deal: ['status', 'organizationId', 'source', 'ownerId'],
  contact: ['organizationId', 'ownerId'],
  organization: ['industry', 'employees', 'ownerId'],
  application: ['status', 'organizationId', 'workMode', 'source', 'ownerId'],
};

/** Fields shown on Kanban cards by default. */
export const DEFAULT_CARD_FIELDS: Record<CrmRecordType, string[]> = {
  lead: ['organizationName', 'email', 'temperature'],
  deal: ['organizationId', 'value', 'expectedCloseDate'],
  contact: ['jobTitle', 'email'],
  organization: ['domain', 'location'],
  application: ['organizationId', 'matchScore', 'deadline'],
};

/** Sections of the record page's side panel ("About this deal"), in order. */
export const PANEL_SECTIONS: Record<CrmRecordType, { title: string; fields: string[] }[]> = {
  lead: [
    { title: 'Person', fields: ['firstName', 'lastName', 'email', 'phone', 'jobTitle', 'location'] },
    { title: 'Company', fields: ['organizationName', 'website', 'industry', 'employees'] },
    { title: 'Details', fields: ['status', 'temperature', 'source', 'ownerId', 'lostReason', 'lostNote', 'convertedDealId', 'createdAt'] },
    { title: 'Campaign emails', fields: ['marketing', 'marketingNote'] },
  ],
  deal: [
    { title: 'Deal', fields: ['name', 'organizationId', 'value', 'probability', 'expectedCloseDate', 'nextStep'] },
    { title: 'Details', fields: ['source', 'ownerId', 'lostReason', 'lostNote', 'closedAt', 'leadId', 'createdAt'] },
  ],
  contact: [
    { title: 'Person', fields: ['firstName', 'lastName', 'jobTitle', 'organizationId'] },
    { title: 'Reach them', fields: ['email', 'phone', 'mobile', 'linkedin', 'location'] },
    { title: 'Details', fields: ['ownerId', 'createdAt'] },
    { title: 'Campaign emails', fields: ['marketing', 'marketingNote'] },
  ],
  organization: [
    { title: 'Company details', fields: ['name', 'description', 'industry', 'industries', 'keywords', 'foundedYear', 'employeeCount', 'employees', 'annualRevenue', 'parentOrganizationId'] },
    { title: 'Reach them', fields: ['domain', 'phone', 'linkedin', 'location'] },
    { title: 'Details', fields: ['ownerId', 'createdAt'] },
  ],
  application: [
    { title: 'The job', fields: ['title', 'organizationId', 'location', 'workMode', 'salaryMin', 'salaryMax', 'salaryPeriod', 'jobUrl', 'skills', 'description'] },
    { title: 'Your application', fields: ['matchScore', 'deadline', 'appliedAt', 'nextStep', 'lostReason', 'lostNote', 'closedAt'] },
    { title: 'Details', fields: ['source', 'postedAt', 'ownerId', 'createdAt'] },
  ],
};

export const EMPLOYEE_RANGES: EmployeeRange[] = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'];

/** The name a record is shown by. People are "First Last"; companies and deals use their name. */
export function recordTitle(record: CrmRecord): string {
  switch (record.type) {
    case 'lead':
    case 'contact':
      return [record.firstName, record.lastName].filter(Boolean).join(' ') || 'Unnamed';
    case 'deal':
    case 'organization':
      return record.name || 'Unnamed';
    case 'application':
      return record.title || 'Untitled role';
  }
}

// ---- Defaults for a new space --------------------------------------------------

/** Frappe CRM's lead statuses, in plain words. */
export const DEFAULT_LEAD_STATUSES: StatusOption[] = [
  { id: 'new', label: 'New', color: 'gray', outcome: 'open' },
  { id: 'contacted', label: 'Contacted', color: 'blue', outcome: 'open' },
  { id: 'nurturing', label: 'Nurturing', color: 'amber', outcome: 'open' },
  { id: 'qualified', label: 'Qualified', color: 'green', outcome: 'won' },
  { id: 'not-a-fit', label: 'Not a fit', color: 'red', outcome: 'lost' },
  { id: 'junk', label: 'Junk', color: 'gray', outcome: 'lost' },
];

/** Frappe CRM's deal stages, with the chance of winning at each. */
export const DEFAULT_DEAL_STATUSES: StatusOption[] = [
  { id: 'qualification', label: 'Qualification', color: 'gray', outcome: 'open', probability: 10 },
  { id: 'demo', label: 'Demo', color: 'blue', outcome: 'open', probability: 25 },
  { id: 'proposal', label: 'Proposal', color: 'indigo', outcome: 'open', probability: 50 },
  { id: 'negotiation', label: 'Negotiation', color: 'amber', outcome: 'open', probability: 70 },
  { id: 'ready-to-close', label: 'Ready to close', color: 'purple', outcome: 'open', probability: 90 },
  { id: 'won', label: 'Won', color: 'green', outcome: 'won', probability: 100 },
  { id: 'lost', label: 'Lost', color: 'red', outcome: 'lost', probability: 0 },
];

export const DEFAULT_LOST_REASONS = ['Price too high', 'Chose a competitor', 'No budget', 'Went quiet', 'Bad timing', 'Not a fit', 'Other'];

export const DEFAULT_SOURCES = ['Website', 'Referral', 'Cold outreach', 'LinkedIn', 'Apollo', 'Inbound email', 'Event', 'Whop'];

export const DEFAULT_INDUSTRIES = ['Software', 'Logistics', 'Healthcare', 'Hospitality', 'Energy', 'Design', 'Finance', 'Retail', 'Manufacturing', 'Education'];

/** A job search's pipeline: from a suggestion to an answer either way. */
export const DEFAULT_APPLICATION_STATUSES: StatusOption[] = [
  { id: 'suggested', label: 'Suggested', color: 'gray', outcome: 'open' },
  { id: 'saved', label: 'Saved', color: 'blue', outcome: 'open' },
  { id: 'evaluated', label: 'Evaluated', color: 'indigo', outcome: 'open' },
  { id: 'applied', label: 'Applied', color: 'purple', outcome: 'open' },
  { id: 'interviewing', label: 'Interviewing', color: 'amber', outcome: 'open' },
  { id: 'offer', label: 'Offer', color: 'teal', outcome: 'open' },
  { id: 'accepted', label: 'Accepted', color: 'green', outcome: 'won' },
  { id: 'declined', label: 'Declined', color: 'gray', outcome: 'lost' },
  { id: 'rejected', label: 'Rejected', color: 'red', outcome: 'lost' },
];

/** Why an application ended; asked when it moves to Declined or Rejected. */
export const DEFAULT_APPLICATION_END_REASONS = [
  'No reply',
  'Rejected after applying',
  'Rejected after an interview',
  'Offer too low',
  'Role filled or closed',
  'Not a good fit',
  'Took another job',
  'Other',
];

export const DEFAULT_JOB_SOURCES = ['freehire', 'Career coach', 'LinkedIn', 'Company website', 'Referral', 'Recruiter', 'Job board', 'Other'];

export function emptyJobProfile(): JobProfile {
  // Where you live comes from your profile (Settings → Language & region); the job search keeps its own copy.
  const home = activeRegion().country.toLowerCase() || undefined;
  return { targetRoles: [], skills: [], countries: [], cities: [], workModes: [], seniority: [], dealBreakers: [], cvs: [], matchThreshold: 60, ...(home ? { homeCountry: home } : {}) };
}

/** The stages a record type moves through in this space (none for contacts and organizations). */
export function statusesOf(space: CrmSpace, type: CrmRecordType): StatusOption[] {
  if (type === 'lead' || type === 'deal') return space.statuses[type];
  if (type === 'application') return space.statuses.application ?? DEFAULT_APPLICATION_STATUSES;
  return [];
}

export function spaceDefaults(kind: SpaceKind = 'sales'): Pick<CrmSpace, 'kind' | 'currency' | 'statuses' | 'lostReasons' | 'sources' | 'industries' | 'jobProfile' | 'jobSearch'> {
  const statuses = { lead: DEFAULT_LEAD_STATUSES.map((s) => ({ ...s })), deal: DEFAULT_DEAL_STATUSES.map((s) => ({ ...s })) };
  if (kind === 'jobs') {
    return {
      kind,
      currency: activeRegion().currency,
      statuses: { ...statuses, application: DEFAULT_APPLICATION_STATUSES.map((s) => ({ ...s })) },
      lostReasons: [...DEFAULT_APPLICATION_END_REASONS],
      sources: [...DEFAULT_JOB_SOURCES],
      industries: [...DEFAULT_INDUSTRIES],
      jobProfile: emptyJobProfile(),
      jobSearch: { savedSearches: [], dismissed: [] },
    };
  }
  return {
    currency: activeRegion().currency,
    statuses,
    lostReasons: [...DEFAULT_LOST_REASONS],
    sources: [...DEFAULT_SOURCES],
    industries: [...DEFAULT_INDUSTRIES],
  };
}
