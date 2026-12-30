import type { Contact, CrmActivity, CrmNote, CrmRecord, CrmSpace, CrmTask, Deal, Lead, Organization, PersonId } from '../../types/crm';
import type { CrmData } from './db';
import { spaceDefaults } from './schema';

/**
 * A small, fictional B2B pipeline so the CRM isn't empty while it's being
 * built. Every company, person and address is invented; domains use the
 * reserved `.example` TLD so nothing can be mistaken for a real business.
 * It lives in its own space marked `sample`, private to the person who loaded
 * it. Every id carries that person's id, so each profile can load (and delete)
 * its own copy without touching anyone else's.
 */

const DAY = 24 * 60 * 60 * 1000;
const at = (daysFromNow: number) => new Date(Date.now() + daysFromNow * DAY).toISOString();
const dateOnly = (daysFromNow: number) => at(daysFromNow).slice(0, 10);

export function createSampleData(ownerId: PersonId): CrmData {
  const spaceId = `space-sample-${ownerId}`;
  const base = (id: string, createdDaysAgo: number, updatedDaysAgo: number) => ({
    id,
    spaceId,
    ownerId,
    assignedTo: [ownerId],
    sharedWith: [],
    custom: {},
    createdAt: at(-createdDaysAgo),
    updatedAt: at(-updatedDaysAgo),
  });

  const space: CrmSpace = {
    id: spaceId,
    name: 'Sample pipeline',
    icon: '🧪',
    ownerId,
    members: [],
    ...spaceDefaults(),
    sample: true,
    createdAt: at(-60),
    updatedAt: at(-1),
  };

  const organizations: Organization[] = [
    { ...base('org-nordlys', 58, 3), type: 'organization', name: 'Nordlys Analytics', domain: 'nordlys-analytics.example', website: 'https://nordlys-analytics.example', industry: 'Software', employees: '51-200', annualRevenue: { amount: 14_000_000, currency: 'EUR' }, description: 'Dashboards for energy traders.', location: { city: 'Oslo', country: 'Norway' } },
    { ...base('org-brightwater', 45, 6), type: 'organization', name: 'Brightwater Logistics', domain: 'brightwater-logistics.example', website: 'https://brightwater-logistics.example', industry: 'Logistics', employees: '201-500', annualRevenue: { amount: 62_000_000, currency: 'EUR' }, description: 'Container haulage across the Benelux.', location: { city: 'Rotterdam', country: 'Netherlands' } },
    { ...base('org-kestrel', 40, 2), type: 'organization', name: 'Kestrel Health', domain: 'kestrel-health.example', website: 'https://kestrel-health.example', industry: 'Healthcare', employees: '11-50', annualRevenue: { amount: 4_200_000, currency: 'EUR' }, description: 'Remote check-ups for small clinics.', location: { city: 'Dublin', country: 'Ireland' } },
    { ...base('org-solace', 33, 9), type: 'organization', name: 'Solace Hotels Group', domain: 'solace-hotels.example', website: 'https://solace-hotels.example', industry: 'Hospitality', employees: '501-1000', annualRevenue: { amount: 88_000_000, currency: 'EUR' }, description: 'Eleven boutique hotels in Portugal and Spain.', location: { city: 'Lisbon', country: 'Portugal' } },
    { ...base('org-arcfield', 21, 1), type: 'organization', name: 'Arcfield Energy', domain: 'arcfield-energy.example', website: 'https://arcfield-energy.example', industry: 'Energy', employees: '1000+', annualRevenue: { amount: 410_000_000, currency: 'EUR' }, description: 'Offshore wind operator.', location: { city: 'Hamburg', country: 'Germany' } },
    { ...base('org-pinecone', 12, 4), type: 'organization', name: 'Pinecone Studio', domain: 'pinecone-studio.example', website: 'https://pinecone-studio.example', industry: 'Design', employees: '1-10', annualRevenue: { amount: 900_000, currency: 'EUR' }, description: 'Brand and product design studio.', location: { city: 'Copenhagen', country: 'Denmark' } },
  ];

  organizations.push({
    ...base('org-fjell', 58, 20), type: 'organization', name: 'Fjell Holdings', domain: 'fjell-holdings.example', website: 'https://fjell-holdings.example', industry: 'Finance', employees: '501-1000', annualRevenue: { amount: 240_000_000, currency: 'EUR' }, description: 'Nordic investment group that owns and grows software and energy-tech companies.', location: { city: 'Bergen', country: 'Norway' },
  });

  // What company enrichment (Apollo, the website) would fill in — shown like Apollo's company details.
  const details: Record<string, Partial<Organization>> = {
    'org-fjell': { industries: ['Finance', 'Investment management'], keywords: ['private equity', 'holding company', 'software', 'energy tech', 'nordics'], foundedYear: 2004, employeeCount: 620 },
    'org-nordlys': { industries: ['Software', 'Energy trading', 'Data & analytics'], keywords: ['dashboards', 'energy trading', 'market data', 'power prices', 'saas', 'data pipelines', 'forecasting', 'b2b', 'nord pool', 'risk management', 'api'], foundedYear: 2016, employeeCount: 140, parentOrganizationId: 'org-fjell' },
    'org-brightwater': { industries: ['Logistics', 'Transportation'], keywords: ['container haulage', 'last mile', 'port logistics', 'fleet management'], foundedYear: 1998, employeeCount: 310 },
    'org-kestrel': { industries: ['Healthcare', 'Software'], keywords: ['telehealth', 'patient portal', 'clinics', 'remote check-ups'], foundedYear: 2020, employeeCount: 34 },
    'org-solace': { industries: ['Hospitality', 'Travel & tourism'], keywords: ['boutique hotels', 'booking', 'portugal', 'spain', 'hospitality tech'], foundedYear: 2009, employeeCount: 720 },
    'org-arcfield': { industries: ['Energy', 'Renewables', 'Utilities'], keywords: ['offshore wind', 'maintenance planning', 'asset management', 'renewable energy', 'north sea'], foundedYear: 2011, employeeCount: 1450 },
    'org-pinecone': { industries: ['Design'], keywords: ['branding', 'product design', 'ux', 'client portals'], foundedYear: 2019, employeeCount: 8 },
  };
  organizations.forEach((org, i) => (organizations[i] = { ...org, ...details[org.id] }));

  const contacts: Contact[] = [
    { ...base('con-ingrid', 57, 3), type: 'contact', firstName: 'Ingrid', lastName: 'Halvorsen', email: 'ingrid@nordlys-analytics.example', phone: '+47 400 00 101', jobTitle: 'Head of Product', organizationId: 'org-nordlys', location: { city: 'Oslo', country: 'Norway' } },
    { ...base('con-bram', 44, 6), type: 'contact', firstName: 'Bram', lastName: 'de Vries', email: 'bram@brightwater-logistics.example', phone: '+31 6 0000 0102', jobTitle: 'Operations Director', organizationId: 'org-brightwater', location: { city: 'Rotterdam', country: 'Netherlands' } },
    { ...base('con-aoife', 39, 2), type: 'contact', firstName: 'Aoife', lastName: 'Byrne', email: 'aoife@kestrel-health.example', phone: '+353 80 000 0103', jobTitle: 'Co-founder & CEO', organizationId: 'org-kestrel', location: { city: 'Dublin', country: 'Ireland' } },
    { ...base('con-tiago', 32, 9), type: 'contact', firstName: 'Tiago', lastName: 'Ferreira', email: 'tiago@solace-hotels.example', phone: '+351 900 000 104', jobTitle: 'Chief Digital Officer', organizationId: 'org-solace', location: { city: 'Lisbon', country: 'Portugal' } },
    { ...base('con-lena', 20, 1), type: 'contact', firstName: 'Lena', lastName: 'Krüger', email: 'lena.krueger@arcfield-energy.example', phone: '+49 150 0000 0105', jobTitle: 'Procurement Lead', organizationId: 'org-arcfield', location: { city: 'Hamburg', country: 'Germany' } },
    { ...base('con-jonas', 19, 5), type: 'contact', firstName: 'Jonas', lastName: 'Weber', email: 'jonas.weber@arcfield-energy.example', jobTitle: 'IT Manager', organizationId: 'org-arcfield', location: { city: 'Hamburg', country: 'Germany' } },
    { ...base('con-freja', 11, 4), type: 'contact', firstName: 'Freja', lastName: 'Lund', email: 'freja@pinecone-studio.example', phone: '+45 20 00 01 07', jobTitle: 'Founder', organizationId: 'org-pinecone', location: { city: 'Copenhagen', country: 'Denmark' } },
  ];

  const leads: Lead[] = [
    { ...base('lead-marta', 2, 0), type: 'lead', firstName: 'Marta', lastName: 'Kowalska', email: 'marta@vistula-foods.example', jobTitle: 'Marketing Manager', organizationName: 'Vistula Foods', website: 'https://vistula-foods.example', industry: 'Retail', employees: '51-200', source: 'Website', status: 'new', temperature: 'warm', location: { city: 'Warsaw', country: 'Poland' } },
    { ...base('lead-elias', 4, 1), type: 'lead', firstName: 'Elias', lastName: 'Lindqvist', email: 'elias@fjord-robotics.example', jobTitle: 'CTO', organizationName: 'Fjord Robotics', website: 'https://fjord-robotics.example', industry: 'Manufacturing', employees: '11-50', source: 'Apollo', status: 'contacted', temperature: 'hot', location: { city: 'Gothenburg', country: 'Sweden' } },
    { ...base('lead-chloe', 6, 2), type: 'lead', firstName: 'Chloé', lastName: 'Martin', email: 'chloe@atelier-lune.example', jobTitle: 'Owner', organizationName: 'Atelier Lune', industry: 'Design', employees: '1-10', source: 'Referral', status: 'nurturing', temperature: 'warm', location: { city: 'Lyon', country: 'France' } },
    { ...base('lead-niko', 9, 3), type: 'lead', firstName: 'Niko', lastName: 'Virtanen', email: 'niko@aurora-edu.example', jobTitle: 'Head of IT', organizationName: 'Aurora Education', industry: 'Education', employees: '201-500', source: 'LinkedIn', status: 'contacted', temperature: 'cold', location: { city: 'Helsinki', country: 'Finland' } },
    { ...base('lead-sofia', 14, 5), type: 'lead', firstName: 'Sofia', lastName: 'Rossi', email: 'sofia@verde-finance.example', jobTitle: 'COO', organizationName: 'Verde Finance', industry: 'Finance', employees: '51-200', source: 'Inbound email', status: 'qualified', temperature: 'hot', location: { city: 'Milan', country: 'Italy' } },
    { ...base('lead-pablo', 18, 11), type: 'lead', firstName: 'Pablo', lastName: 'García', email: 'pablo@sierra-retail.example', jobTitle: 'E-commerce Lead', organizationName: 'Sierra Retail', industry: 'Retail', employees: '501-1000', source: 'Event', status: 'not-a-fit', temperature: 'cold', lostReason: 'No budget', location: { city: 'Madrid', country: 'Spain' } },
    { ...base('lead-emma', 1, 0), type: 'lead', firstName: 'Emma', lastName: 'Novak', email: 'emma@kobra-labs.example', jobTitle: 'Founder', organizationName: 'Kobra Labs', industry: 'Software', employees: '1-10', source: 'Whop', status: 'new', temperature: 'warm', location: { city: 'Ljubljana', country: 'Slovenia' } },
  ];

  const deals: Deal[] = [
    { ...base('deal-nordlys', 50, 3), type: 'deal', name: 'Nordlys — analytics dashboard rebuild', organizationId: 'org-nordlys', contactIds: ['con-ingrid'], status: 'proposal', value: { amount: 38_000, currency: 'EUR' }, expectedCloseDate: dateOnly(18), source: 'Referral', nextStep: 'Walk Ingrid through the proposal' },
    { ...base('deal-brightwater', 42, 6), type: 'deal', name: 'Brightwater — driver app', organizationId: 'org-brightwater', contactIds: ['con-bram'], status: 'negotiation', value: { amount: 64_500, currency: 'EUR' }, expectedCloseDate: dateOnly(9), source: 'Cold outreach', nextStep: 'Agree payment terms' },
    { ...base('deal-kestrel', 37, 2), type: 'deal', name: 'Kestrel — patient portal', organizationId: 'org-kestrel', contactIds: ['con-aoife'], status: 'demo', value: { amount: 21_000, currency: 'EUR' }, expectedCloseDate: dateOnly(30), source: 'LinkedIn', nextStep: 'Demo booked for Thursday' },
    { ...base('deal-solace', 30, 9), type: 'deal', name: 'Solace — booking engine', organizationId: 'org-solace', contactIds: ['con-tiago'], status: 'lost', value: { amount: 120_000, currency: 'EUR' }, closedAt: at(-9), source: 'Event', lostReason: 'Chose a competitor', lostNote: 'Went with their existing hotel-software vendor.' },
    { ...base('deal-arcfield', 20, 1), type: 'deal', name: 'Arcfield — maintenance planning tool', organizationId: 'org-arcfield', contactIds: ['con-lena', 'con-jonas'], status: 'qualification', value: { amount: 95_000, currency: 'EUR' }, expectedCloseDate: dateOnly(60), source: 'Apollo', nextStep: 'Find out who signs off the budget' },
    { ...base('deal-pinecone', 11, 4), type: 'deal', name: 'Pinecone — client portal', organizationId: 'org-pinecone', contactIds: ['con-freja'], status: 'won', value: { amount: 12_500, currency: 'EUR' }, closedAt: at(-4), source: 'Referral' },
  ];

  const records: CrmRecord[] = [...organizations, ...contacts, ...leads, ...deals];

  const activity = (id: string, recordId: string, recordType: CrmRecord['type'], daysAgo: number, extra: Partial<CrmActivity>): CrmActivity => ({
    id, spaceId, recordId, recordType, kind: 'created', actorId: ownerId, at: at(-daysAgo), ...extra,
  });
  const activities: CrmActivity[] = [
    ...records.map((r) => activity(`act-created-${r.id}`, r.id, r.type, (Date.now() - new Date(r.createdAt).getTime()) / DAY, { kind: 'created' })),
    activity('act-nordlys-1', 'deal-nordlys', 'deal', 30, { kind: 'changed', changes: [{ field: 'status', label: 'Stage', from: 'Qualification', to: 'Demo' }] }),
    activity('act-nordlys-2', 'deal-nordlys', 'deal', 12, { kind: 'changed', changes: [{ field: 'status', label: 'Stage', from: 'Demo', to: 'Proposal' }] }),
    activity('act-nordlys-3', 'deal-nordlys', 'deal', 3, { kind: 'comment', text: 'Ingrid liked the demo — she wants the proposal to include a support plan.' }),
    activity('act-brightwater-1', 'deal-brightwater', 'deal', 6, { kind: 'changed', changes: [{ field: 'status', label: 'Stage', from: 'Proposal', to: 'Negotiation' }, { field: 'value', label: 'Value', from: '€58,000', to: '€64,500' }] }),
    activity('act-solace-1', 'deal-solace', 'deal', 9, { kind: 'changed', changes: [{ field: 'status', label: 'Stage', from: 'Negotiation', to: 'Lost' }, { field: 'lostReason', label: 'Lost reason', from: '', to: 'Chose a competitor' }] }),
    activity('act-elias-1', 'lead-elias', 'lead', 1, { kind: 'changed', changes: [{ field: 'status', label: 'Status', from: 'New', to: 'Contacted' }] }),
  ];

  const notes: CrmNote[] = [
    { id: 'note-nordlys-1', spaceId, recordId: 'deal-nordlys', recordType: 'deal', title: 'Discovery call', content: 'Their traders rebuild the same dashboard every morning. Main pain: data arrives late from two vendors. Budget sits with Ingrid; IT (2 people) must approve hosting.', ownerId, createdAt: at(-28), updatedAt: at(-28) },
    { id: 'note-arcfield-1', spaceId, recordId: 'deal-arcfield', recordType: 'deal', title: 'Who decides?', content: 'Lena runs procurement but the maintenance lead owns the problem. Ask Jonas for an intro.', ownerId, createdAt: at(-2), updatedAt: at(-2) },
    { id: 'note-general-1', spaceId, title: 'Pricing idea', content: 'Offer a fixed-price discovery sprint (2 weeks) before quoting the full build.', ownerId, createdAt: at(-5), updatedAt: at(-5) },
  ];

  const task = (id: string, title: string, extra: Partial<CrmTask>): CrmTask => ({
    id, spaceId, title, description: '', status: 'todo', priority: 'medium', ownerId, assigneeId: ownerId, createdAt: at(-3), updatedAt: at(-3), ...extra,
  });
  const tasks: CrmTask[] = [
    task('task-nordlys-1', 'Send the proposal with a support plan', { recordId: 'deal-nordlys', recordType: 'deal', priority: 'high', dueDate: dateOnly(2) }),
    task('task-brightwater-1', 'Draft payment terms for Bram', { recordId: 'deal-brightwater', recordType: 'deal', status: 'in-progress', dueDate: dateOnly(1) }),
    task('task-kestrel-1', 'Prepare the patient-portal demo', { recordId: 'deal-kestrel', recordType: 'deal', dueDate: dateOnly(4) }),
    task('task-elias-1', 'Follow up with Elias about the robotics pilot', { recordId: 'lead-elias', recordType: 'lead', priority: 'high', dueDate: dateOnly(-1) }),
    task('task-marta-1', 'Qualify Vistula Foods', { recordId: 'lead-marta', recordType: 'lead', status: 'backlog', priority: 'low' }),
    task('task-pinecone-1', 'Kick-off meeting with Freja', { recordId: 'deal-pinecone', recordType: 'deal', status: 'done', dueDate: dateOnly(-3) }),
  ];

  return withOwnerIds({ spaces: [space], records, activities, notes, tasks, views: [], notifications: [], files: [], campaigns: [] }, ownerId);
}

/** Suffixes every sample id (and every reference to one) with the owner's id, so profiles never share or collide on sample rows. */
function withOwnerIds(data: CrmData, ownerId: PersonId): CrmData {
  const own = (id: string | undefined) => (id ? `${id}.${ownerId}` : id);
  return {
    spaces: data.spaces,
    records: data.records.map((r): CrmRecord => {
      const base = { ...r, id: own(r.id)! };
      if (base.type === 'contact') return { ...base, organizationId: own(base.organizationId) };
      if (base.type === 'deal') return { ...base, organizationId: own(base.organizationId), contactIds: base.contactIds.map((c) => own(c)!), leadId: own(base.leadId) };
      if (base.type === 'lead') return { ...base, convertedDealId: own(base.convertedDealId) };
      if (base.type === 'organization') return { ...base, parentOrganizationId: own(base.parentOrganizationId) };
      return base;
    }),
    activities: data.activities.map((a) => ({ ...a, id: own(a.id)!, recordId: own(a.recordId)!, refId: own(a.refId) })),
    notes: data.notes.map((n) => ({ ...n, id: own(n.id)!, recordId: own(n.recordId) })),
    tasks: data.tasks.map((k) => ({ ...k, id: own(k.id)!, recordId: own(k.recordId) })),
    views: data.views,
    notifications: [],
    files: [],
    campaigns: [],
  };
}
