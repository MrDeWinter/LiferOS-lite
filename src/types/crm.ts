/**
 * CRM domain model (Workspace → CRM).
 *
 * Inspired by Frappe CRM's data model (leads, deals, contacts, organizations),
 * rebuilt for LiferOS. Every record lives in a space and has an owner, and
 * nothing is visible to anyone else until it is shared — either by sharing the
 * whole space or the single record. Records have typed core fields plus a
 * `custom` bag for user-defined fields (the custom-field editor comes later).
 */

/** A LiferOS person. Today the profile role ('author', …); a Supabase user id later. */
export type PersonId = string;

export type CrmRecordType = 'lead' | 'deal' | 'contact' | 'organization' | 'application';

/**
 * What a space is for: selling (leads and deals) or finding work (applications).
 * Both keep companies and people, so a recruiter is a contact like any other.
 */
export type SpaceKind = 'sales' | 'jobs';

/** ISO 4217 code. EUR is the default everywhere. */
export type CurrencyCode = string;

export interface Money {
  amount: number;
  currency: CurrencyCode;
}

export interface CrmLocation {
  city?: string;
  region?: string;
  country?: string;
  /** Set once the place has been found on a map (Odin's CRM layer reads these). */
  lat?: number;
  lng?: number;
}

export type EmployeeRange = '1-10' | '11-50' | '51-200' | '201-500' | '501-1000' | '1000+';

export type Temperature = 'cold' | 'warm' | 'hot';

/** Colours a status can take; each maps to a system colour token. */
export type StatusColor = 'gray' | 'blue' | 'indigo' | 'purple' | 'teal' | 'green' | 'amber' | 'orange' | 'red' | 'pink';

/** Where a status leaves the record: still being worked on, or closed either way. */
export type StatusOutcome = 'open' | 'won' | 'lost';

export interface StatusOption {
  id: string;
  label: string;
  color: StatusColor;
  outcome: StatusOutcome;
  /** Deals only: default chance of winning at this stage, 0–100. */
  probability?: number;
}

// ---- Job search ------------------------------------------------------------------

export type WorkMode = 'remote' | 'hybrid' | 'onsite';

export type SalaryPeriod = 'year' | 'month' | 'day' | 'hour';

/** A CV kept as plain text: what matching, evaluation and tailoring read. */
export interface JobCv {
  id: string;
  name: string;
  text: string;
  /** Skills employers ask for that this CV mentions (found without AI when it's saved). */
  skills?: string[];
  /** What LiferOS saw in the file it was imported from, for the CV check (the file itself isn't kept). */
  file?: CvFileFacts;
  /**
   * The CV in parts (JSON Resume's shape: src/lib/jobs/resume.ts). When it's there, `text` is made from it on
   * every save, so matching, the CV check and the Career coach read the same CV.
   */
  resume?: CvResume;
  /** The main CV: the one others are variants of, and the one a public page and the career map start from. */
  main?: boolean;
  /** What this CV is for, in the person's words ("Product roles", "Nordic sales"). */
  purpose?: string;
  /** The CV it was made from (a variant), by id. */
  from?: string;
  /** How it looks as a file: its template, colour, fonts, photo and paper (src/lib/jobs/cvDesign.ts). */
  design?: CvDesign;
  updatedAt: string;
}

/** LiferOS's own CV templates. All but the sidebar are one column, which the programs that read CVs read in order. */
export type CvTemplateId = 'classic' | 'executive' | 'tech' | 'sidebar';

export interface CvDesign {
  template: CvTemplateId;
  /** The accent colour, as #rrggbb. */
  accent: string;
  /** A font pairing's id (src/data/fontshareFonts.ts FONT_PAIRINGS), or 'system' for the computer's own. */
  fonts?: string;
  /** Show the person's profile photo. */
  photo?: boolean;
  paper?: 'a4' | 'letter';
  /** Tighter or roomier spacing. */
  size?: 'compact' | 'normal';
}

/** A letter in a CV's look: a cover letter for an application, or a resignation letter. */
export interface CvLetter {
  kind: 'cover' | 'resignation';
  /** Who it's to, a line each (name, company, address). */
  to?: string;
  /** "2026-11-21"; left out: the day it's downloaded. */
  date?: string;
  subject?: string;
  greeting?: string;
  /** The letter itself; a blank line between paragraphs. */
  body: string;
  closing?: string;
  updatedAt: string;
}

/** How freely the Career coach may reword a CV for a job. It never adds what the CV doesn't show, at any level. */
export type TailorLevel = 'close' | 'balanced' | 'bold';

/** One change the Career coach suggests to a CV in parts, for the person to keep, edit or refuse. */
export interface CvChange {
  id: string;
  /** The section it's in ('summary', 'work', 'skills', an own section's id…). */
  section: string;
  /** The entry it's in (a job's, a school's… id), when it's in one. */
  entryId?: string;
  /**
   * label: the headline · summary: the summary · entry-summary: a job's own lines · point: rewrite a point ·
   * drop-point: leave a point out · move-point: move a point to `to` · skills-order: the skills in a new order.
   */
  field: 'label' | 'summary' | 'entry-summary' | 'point' | 'drop-point' | 'move-point' | 'skills-order';
  /** Which point (0 is the first). */
  index?: number;
  /** Where a moved point goes. */
  to?: number;
  /** What it says now (read from the CV, never from the coach). */
  before?: string;
  /** What it would say: the coach's, then the person's own edit. "[…]" marks what only the person knows. */
  after?: string;
  why: string;
  /** For a point that needs a number or fact only the person knows: the question. */
  needs?: string;
  status: 'open' | 'kept' | 'refused';
}

/** Changes the Career coach suggested to one CV: tailoring it for a job, better points, or a translation. */
export interface CvReview {
  id: string;
  kind: 'tailor' | 'points' | 'translate';
  /** The CV it starts from. */
  cvId: string;
  applicationId?: string;
  level?: TailorLevel;
  at: string;
  summary: string;
  changes: CvChange[];
  /** What to think about: for the cover letter, lines to check, skills to build, and what was held back. */
  consider?: { forLetter: string[]; toCheck: string[]; skillsToBuild: string[]; heldBack: string[] };
  /** A translation: the whole CV in parts, in `language`. */
  resume?: CvResume;
  language?: string;
  /** Saved: the CV it became. */
  done?: { cvId: string; at: string };
}

/** A letter kept on the profile (resignation letters), with a name of its own. */
export interface ProfileLetter extends CvLetter {
  id: string;
  name: string;
  /** The CV whose look and contact details it takes. */
  cvId?: string;
}

/** Exactly what went to an employer, kept when an application was marked Applied (or by hand). */
export interface SentCopy {
  at: string;
  cv?: { id: string; name: string; text: string; resume?: CvResume; design?: CvDesign };
  letter?: CvLetter;
  /** Kept when it was marked Applied, or by the person's own "Keep a copy now". */
  how: 'applied' | 'by-hand';
}

/** A date in a CV: "2021" or "2021-03". */
export type CvDate = string;

export interface CvBasics {
  name: string;
  /** The headline under the name ("Customer success manager"). */
  label?: string;
  email?: string;
  phone?: string;
  /** A website. */
  url?: string;
  location?: { city?: string; region?: string; countryCode?: string };
  summary?: string;
  profiles?: { network: string; username?: string; url?: string }[];
}

export interface CvWork {
  id: string;
  /** The employer. */
  name: string;
  position: string;
  location?: string;
  url?: string;
  startDate?: CvDate;
  /** Left out with a start date: still there. */
  endDate?: CvDate;
  summary?: string;
  highlights: string[];
}

export interface CvEducation {
  id: string;
  institution: string;
  /** The degree ("BSc", "Master"). */
  studyType?: string;
  /** The field ("Business administration"). */
  area?: string;
  startDate?: CvDate;
  endDate?: CvDate;
  score?: string;
  courses?: string[];
}

export interface CvSkill {
  id: string;
  name: string;
  level?: string;
  keywords?: string[];
}

export interface CvLanguage {
  id: string;
  language: string;
  fluency?: string;
}

export interface CvCertificate {
  id: string;
  name: string;
  issuer?: string;
  date?: CvDate;
  url?: string;
}

export interface CvProject {
  id: string;
  name: string;
  description?: string;
  highlights: string[];
  keywords?: string[];
  startDate?: CvDate;
  endDate?: CvDate;
  url?: string;
}

export interface CvVolunteer {
  id: string;
  organization: string;
  position?: string;
  startDate?: CvDate;
  endDate?: CvDate;
  summary?: string;
  highlights: string[];
}

export interface CvAward {
  id: string;
  title: string;
  awarder?: string;
  date?: CvDate;
  summary?: string;
}

export interface CvPublication {
  id: string;
  name: string;
  publisher?: string;
  releaseDate?: CvDate;
  url?: string;
  summary?: string;
}

export interface CvInterest {
  id: string;
  name: string;
  keywords?: string[];
}

export interface CvReference {
  id: string;
  name: string;
  reference?: string;
}

/** A section of the person's own ("Board roles", "Speaking"): a heading and its lines. */
export interface CvOwnSection {
  id: string;
  title: string;
  items: string[];
}

/** The parts of a CV that are lists, in JSON Resume's names. */
export type CvSectionId = 'summary' | 'work' | 'education' | 'skills' | 'languages' | 'certificates' | 'projects' | 'volunteer' | 'awards' | 'publications' | 'interests' | 'references';

/** A CV in parts: JSON Resume's sections, the person's own sections, and how they're shown. */
export interface CvResume {
  basics: CvBasics;
  work: CvWork[];
  education: CvEducation[];
  skills: CvSkill[];
  languages: CvLanguage[];
  certificates: CvCertificate[];
  projects: CvProject[];
  volunteer: CvVolunteer[];
  awards: CvAward[];
  publications: CvPublication[];
  interests: CvInterest[];
  references: CvReference[];
  own: CvOwnSection[];
  /** The CV's own language ("en", "sv"…): its headings, month names and "present". */
  language?: string;
  /** Headings the person wrote for the built-in sections. */
  titles?: Partial<Record<CvSectionId, string>>;
  /** The order sections are shown in (section ids and own sections' ids); any left out follow in the usual order. */
  order?: string[];
  /** Sections kept but not shown. */
  hidden?: string[];
}

/** What LiferOS saw in a CV's file when it was imported: the layout the CV check can't see in text. */
export interface CvFileFacts {
  kind: 'pdf' | 'docx' | 'text';
  pages?: number;
  /** PDF pages where text sits side by side in columns or a table. */
  columnPages?: number;
  /** Tables in a Word file. */
  tables?: number;
  /** How long the text was then: once it's been rewritten a lot, these no longer describe it. */
  textLength?: number;
}

/**
 * Hard rules that rule a job out, checked against what the posting states.
 * (Typed deal-breaker words are separate: those look for the words themselves.)
 */
export type DealBreakerRule =
  | 'onsite'
  | 'hybrid'
  | 'not-open-to-me'
  | 'relocation'
  | 'no-visa'
  | 'clearance'
  | 'no-pay'
  | 'contract'
  | 'part-time';

/** What someone is looking for. Private to their job-search space. */
export interface JobProfile {
  /** Roles to search for, e.g. "Account executive", "Sales manager". */
  targetRoles: string[];
  /** Skills they have, in their own words (matched against postings). */
  skills: string[];
  /** Regions they'd work in: "eu", "uk", "global" (anywhere in the world)… */
  regions?: string[];
  /** ISO country codes they'd work in (e.g. "nl", "de"). */
  countries: string[];
  /** Where they live (ISO code), for remote jobs only open to certain countries. */
  homeCountry?: string;
  /** Cities, when it has to be somewhere specific. */
  cities: string[];
  workModes: WorkMode[];
  /** freehire's seniority words: junior, middle, senior, lead… */
  seniority: string[];
  /** The least they'd accept, per year. */
  minSalary?: Money;
  /** Words that rule a job out when a posting uses them (e.g. "commission only", "night shifts"). */
  dealBreakers: string[];
  /** Deal-breakers checked against the posting's details. */
  dealBreakerRules?: DealBreakerRule[];
  cvs: JobCv[];
  /** Letters that aren't for one application (resignation letters). */
  letters?: ProfileLetter[];
  /** Suggestions below this match (0–100) aren't kept. */
  matchThreshold: number;
}

/** The filters of a job search, as Discover shows them. */
export interface JobSearchFilters {
  q: string;
  /** Regions ("eu", "global"…); together with countries and cities they mean "any of these places". */
  regions?: string[];
  countries: string[];
  cities: string[];
  workModes: WorkMode[];
  seniority: string[];
  /** Only postings freehire first saw within this many days. */
  postedWithinDays?: number;
  /** Leave out old and always-open postings. */
  freshOnly: boolean;
}

/** A search that's checked for new jobs every time the job search is opened (at most twice a day). */
export interface SavedJobSearch {
  id: string;
  name: string;
  filters: JobSearchFilters;
  lastCheckedAt?: string;
  createdAt: string;
}

export type InterviewKind = 'call' | 'video' | 'onsite' | 'assignment' | 'final' | 'other';

/** How a round went: still to come, done and waiting to hear, passed, or not. */
export type InterviewOutcome = 'upcoming' | 'waiting' | 'passed' | 'not-passed';

/** One interview round on an application. */
export interface InterviewRound {
  id: string;
  kind: InterviewKind;
  /** Local date and time, "2026-10-03T14:00". */
  at?: string;
  /** Contacts in the CRM you're meeting. */
  withContactIds: string[];
  /** Anyone else, by name. */
  withNames?: string;
  prep: string;
  debrief: string;
  outcome: InterviewOutcome;
  /** The reminder task made for it. */
  taskId?: string;
}

/** What was offered, and what to check before saying yes. */
export interface JobOffer {
  salary?: Money;
  salaryPeriod?: SalaryPeriod;
  /** Bonus, commission, equity: in their words. */
  extras?: string;
  startDate?: string;
  /** When they want an answer. */
  answerBy?: string;
  notes?: string;
  /** Ticked items of the "before you say yes" list, by id. */
  checked?: string[];
}

/** The kinds of help the Career coach (career-ops, in The Business) gives. */
export type CoachKind =
  // On an application.
  | 'evaluate'
  | 'tailor-cv'
  | 'cover-letter'
  | 'interview-prep'
  | 'negotiate'
  | 'research-company'
  | 'outreach'
  | 'follow-up'
  // For the whole job search.
  | 'read-cv'
  | 'find-jobs'
  | 'write-cv'
  | 'split-cv'
  | 'improve-points'
  | 'translate-cv'
  | 'resignation-letter';

/** One request sent to the Career coach, as a task in The Business. */
export interface CoachRequest {
  id: string;
  kind: CoachKind;
  /** The task in The Business. */
  issueId: string;
  /** Its readable name there, e.g. "LIF-42". */
  identifier?: string;
  status: 'sent' | 'done' | 'failed';
  sentAt: string;
  answeredAt?: string;
  /** Why it failed, or the answer's one-line summary. */
  note?: string;
  /** For reading a CV: which one. */
  cvId?: string;
  /** Tailoring: how freely. */
  level?: TailorLevel;
  /** Translating: into which language. */
  language?: string;
}

/** The Career coach's evaluation of a job (career-ops' 1–5 score). */
export interface CoachEvaluation {
  score: number;
  verdict?: 'apply' | 'maybe' | 'skip';
  summary: string;
  strengths: string[];
  gaps: string[];
  warnings: string[];
  at: string;
}

/** What the Career coach may do for this job search (set on the Profile page). */
export interface CoachSettings {
  enabled: boolean;
  /** The organization in The Business, and the coach agent in it. */
  companyId?: string;
  agentId?: string;
  /** The CV it may read (none: requests go without a CV). */
  cvId?: string;
  /** It may read every CV on the profile (cvId is then unused): it picks the one that fits a job. */
  allCvs?: boolean;
}

/** The CV the Career coach found fits a job as it is, so it's sent rather than a tailored one. */
export interface CvToSend {
  cvId: string;
  /** Why it fits, in the coach's words. */
  why: string;
  at: string;
}

/** What the Career coach read in a CV: suggestions the person can add to their profile. */
export interface CvReading {
  cvId: string;
  at: string;
  summary: string;
  skills: string[];
  targetRoles: string[];
  seniority: string[];
}

/** A CV the Career coach wrote, waiting for the person to keep or discard it. */
export interface CvDraft {
  at: string;
  name: string;
  markdown: string;
}

export interface JobSearchState {
  coach?: CoachSettings;
  cvDraft?: CvDraft;
  /** A CV the Career coach split into parts, waiting for the person to check it. */
  cvSplit?: { cvId: string; at: string; resume: CvResume };
  /** Changes the Career coach suggested to CVs (tailoring, better points, translations), newest last, capped. */
  cvReviews?: CvReview[];
  /** Profile-level requests to the Career coach (reading a CV). */
  coachRequests?: CoachRequest[];
  cvReading?: CvReading;
  savedSearches: SavedJobSearch[];
  /** Postings dismissed from Discover (their source keys), so they don't come back. Newest last, capped. */
  dismissed: string[];
}

/** A product or service the space sells, remembered so the next deal can reuse its price. */
export interface CatalogProduct {
  id: string;
  name: string;
  unitPrice: number;
  currency: CurrencyCode;
}

/** One line of a deal's products table (Frappe's deal products). */
export interface DealProduct {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  /** 0–100. */
  discountPercent: number;
}

// ---- Sharing -------------------------------------------------------------------

export type SpaceRole = 'admin' | 'editor' | 'viewer';

export interface SpaceMember {
  personId: PersonId;
  role: SpaceRole;
  addedAt: string;
}

export interface RecordShare {
  personId: PersonId;
  access: 'view' | 'edit';
}

/**
 * A CRM space: one pipeline with its own records and settings, e.g. "My
 * consulting" or "Wedding vendors". Private to its owner until members are added.
 */
export interface CrmSpace {
  id: string;
  name: string;
  icon: string;
  /** Sales when absent (spaces made before job search existed). */
  kind?: SpaceKind;
  ownerId: PersonId;
  members: SpaceMember[];
  currency: CurrencyCode;
  /** Editable lists (config is data: statuses, reasons and sources live here, not in code). */
  statuses: { lead: StatusOption[]; deal: StatusOption[]; application?: StatusOption[] };
  lostReasons: string[];
  sources: string[];
  industries: string[];
  /** Products and services this space sells (grows as they're added to deals). */
  products?: CatalogProduct[];
  /** True for the generated sample space, so it can be recognised and removed. */
  sample?: boolean;
  /** Job-search spaces: what the person is looking for, and their saved searches. */
  jobProfile?: JobProfile;
  jobSearch?: JobSearchState;
  /** Emails written once and sent many times, kept with the space (its editors change them). */
  emailTemplates?: EmailTemplate[];
  /** Fields the space added to its records (Customise → Fields; its owner and admins change them). */
  customFields?: CustomFieldDef[];
  /** How each record type's page is laid out, when the space changed it (Customise → Layouts). */
  layouts?: Partial<Record<CrmRecordType, RecordLayout>>;
  /** Who new leads and deals go to (Customise → Assignment): the first rule that's on and matches decides. */
  assignmentRules?: AssignmentRule[];
  /** How fast new leads should get a reply, in working hours (Customise → Reply targets). */
  replyTargets?: ReplyTargets;
  createdAt: string;
  updatedAt: string;
}

/**
 * An email template. Its blanks are written as they read, e.g. "[First name]"
 * (lib/crm/emails.ts: TEMPLATE_BLANKS), and filled in from the CRM when it's used.
 */
export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  html: string;
  updatedAt: string;
}

/** Who a new lead or deal goes to, when it matches. */
export interface AssignmentRule {
  id: string;
  name: string;
  type: 'lead' | 'deal';
  /** Only new ones matching all of these (as list filters); none: every new one. */
  conditions: ViewFilter[];
  /** Who gets them (people who can change the space). */
  people: PersonId[];
  /** Taking turns, or whoever has the fewest open ones. */
  how: 'turns' | 'fewest';
  on: boolean;
  /** Taking turns: who got the last one. */
  last?: PersonId;
}

/** A space's working hours for one weekday (24-hour "09:00"), or null when nobody works that day. */
export type WorkingDay = { start: string; end: string } | null;

/**
 * How fast new leads should get a reply: within so many working hours (a day's
 * working hours, skipping days off and holidays). A lead gets its reply with the
 * first email, WhatsApp message or text sent to it, or a call that was answered.
 */
export interface ReplyTargets {
  on: boolean;
  /** Working hours to reply within. */
  hours: number;
  /** Working hours by weekday, Sunday first (Date.getDay()). */
  week: WorkingDay[];
  holidays: { date: string; name: string }[];
  /** Leads that came in before the targets were switched on aren't measured. */
  since: string;
}

/** A record page's side panel, as a space arranged it: sections of fields, and fields it hides. */
export interface RecordLayout {
  panel: { title: string; fields: string[] }[];
  /** Fields left off the page (fields neither placed nor hidden show under "More details"). */
  hidden?: string[];
}

/** The kinds of field a space can add, as people choose them. */
export type CustomFieldKind = 'text' | 'longText' | 'number' | 'money' | 'date' | 'choice' | 'tags' | 'yesNo' | 'email' | 'phone' | 'url' | 'person' | 'record';

/**
 * A field a space added to one record type. Its values live in each record's
 * `custom` bag under the field's id, and the field works everywhere the
 * built-in ones do (lists, filters, sorting, groups, cards, the record page).
 */
export interface CustomFieldDef {
  id: string;
  type: CrmRecordType;
  label: string;
  kind: CustomFieldKind;
  /** For `choice`: what can be chosen. */
  choices?: string[];
  /** For `record`: which kind of record it points at. */
  linkTo?: CrmRecordType;
  /** Asked for when a record is added. */
  onAdd?: boolean;
  createdAt: string;
}

// ---- Records -------------------------------------------------------------------

export type CustomFieldValue = string | number | boolean | null | string[] | Money;

interface RecordBase {
  id: string;
  spaceId: string;
  /** Who is responsible for the record. */
  ownerId: PersonId;
  assignedTo: PersonId[];
  /** People given this one record without being members of its space. */
  sharedWith: RecordShare[];
  custom: Record<string, CustomFieldValue>;
  createdAt: string;
  updatedAt: string;
}

export interface Organization extends RecordBase {
  type: 'organization';
  name: string;
  /** Normalised web domain (e.g. "acme.example") — the key that keeps organisations unique. */
  domain?: string;
  website?: string;
  /** The main industry (shown under the name, used for grouping). */
  industry?: string;
  /** Every industry it works in (Apollo lists several), filled in by hand or by enrichment. */
  industries?: string[];
  /** What it does, as short tags (from its website or enrichment). */
  keywords?: string[];
  foundedYear?: number;
  /** The size band; `employeeCount` is the exact number when known. */
  employees?: EmployeeRange;
  employeeCount?: number;
  annualRevenue?: Money;
  phone?: string;
  linkedin?: string;
  /** "Company details": what the company does, in a few sentences. */
  description?: string;
  location?: CrmLocation;
  /** The group it belongs to when it is a subsidiary (its subsidiaries point back here). */
  parentOrganizationId?: string;
}

/**
 * May this person get campaign emails? Agreed: they said yes. Business: a
 * business contact emailed on legitimate interest (B2B campaigns only).
 * Unsubscribed: never again (set when they unsubscribe or report spam).
 * Unset: not asked, so no campaigns.
 */
export type MarketingPermission = 'agreed' | 'business' | 'unsubscribed';

/** Campaign permission, kept on leads and contacts. */
interface MarketingFields {
  marketing?: MarketingPermission;
  /** When it was last set, and how ("Unsubscribed by email", "Agreed at the fair"). */
  marketingAt?: string;
  marketingNote?: string;
}

/** Leads and contacts: whose WhatsApp and texts with them go on their timeline. */
interface MessageFields {
  /**
   * In a space someone else owns: the people who chose to put their WhatsApp and
   * texts with this person on this timeline (in their own spaces it happens by itself).
   */
  messagesLoggedBy?: PersonId[];
}

export interface Contact extends RecordBase, MarketingFields, MessageFields {
  type: 'contact';
  firstName: string;
  lastName?: string;
  /** Lower-cased — one of the keys that keeps people unique. */
  email?: string;
  phone?: string;
  mobile?: string;
  jobTitle?: string;
  organizationId?: string;
  linkedin?: string;
  location?: CrmLocation;
}

export interface Lead extends RecordBase, MarketingFields, MessageFields {
  type: 'lead';
  firstName: string;
  lastName?: string;
  email?: string;
  phone?: string;
  jobTitle?: string;
  /** Free text until the lead is converted and an Organization is created or matched. */
  organizationName?: string;
  website?: string;
  industry?: string;
  employees?: EmployeeRange;
  source?: string;
  status: string;
  temperature?: Temperature;
  /** 0–100, set by scoring rules later. */
  score?: number;
  convertedDealId?: string;
  lostReason?: string;
  lostNote?: string;
  location?: CrmLocation;
}

export interface Deal extends RecordBase {
  type: 'deal';
  name: string;
  organizationId?: string;
  contactIds: string[];
  leadId?: string;
  status: string;
  value?: Money;
  /** Overrides the stage's default probability when set. */
  probability?: number;
  expectedCloseDate?: string;
  closedAt?: string;
  source?: string;
  nextStep?: string;
  lostReason?: string;
  lostNote?: string;
  /** Line items; when there are any, the deal's value is their total. */
  products?: DealProduct[];
}

/**
 * A job someone is interested in, from "suggested" through applying to an
 * offer (a job-search space's pipeline, like deals are a sales pipeline).
 */
export interface Application extends RecordBase {
  type: 'application';
  /** The role, e.g. "Senior account executive". */
  title: string;
  organizationId?: string;
  /** The company's name as the posting gives it, kept even without an organization record. */
  companyName?: string;
  /** Recruiters, hiring managers and referrers. */
  contactIds: string[];
  status: string;
  /** Where the job was found (from the space's list: freehire, LinkedIn, Referral…). */
  source?: string;
  /** The posting it came from, e.g. "freehire:product-manager-incision-gaitn23o" — keeps one entry per job. */
  sourceKey?: string;
  /** The employer's own page for the job, where you apply. */
  jobUrl?: string;
  location?: CrmLocation;
  workMode?: WorkMode;
  salaryMin?: Money;
  salaryMax?: Money;
  salaryPeriod?: SalaryPeriod;
  postedAt?: string;
  appliedAt?: string;
  /** Apply before this date. */
  deadline?: string;
  /** 0–100: LiferOS's quick match against the job-search profile (rules only, no AI). */
  matchScore?: number;
  /** The reasons behind the match, in plain words. */
  matchNotes?: string[];
  skills?: string[];
  /** The posting's text (plain, trimmed), kept for evaluation and tailoring. */
  description?: string;
  nextStep?: string;
  interviews?: InterviewRound[];
  offer?: JobOffer;
  /** Help asked of the Career coach, newest last. */
  coach?: CoachRequest[];
  evaluation?: CoachEvaluation;
  /** Which of the person's CVs to send for this job, when the coach found one that fits. */
  cvToSend?: CvToSend;
  /** The CV the person chose for this job (CV & letter tab), by id. */
  cvId?: string;
  /** The cover letter for this job. */
  coverLetter?: CvLetter;
  /** What was sent, kept when it was marked Applied. */
  sent?: SentCopy;
  closedAt?: string;
  lostReason?: string;
  lostNote?: string;
}

export type CrmRecord = Lead | Deal | Contact | Organization | Application;

export type RecordOfType<T extends CrmRecordType> = Extract<CrmRecord, { type: T }>;

export function lineAmount(line: DealProduct): number {
  return line.quantity * line.unitPrice * (1 - Math.min(100, Math.max(0, line.discountPercent)) / 100);
}

/** Subtotal before discounts, the discounts, and the total. */
export function productTotals(lines: DealProduct[]): { subtotal: number; discount: number; total: number } {
  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const total = lines.reduce((sum, l) => sum + lineAmount(l), 0);
  return { subtotal, discount: subtotal - total, total };
}

// ---- Activity, notes and tasks (the record page's timeline) --------------------

export interface FieldChange {
  field: string;
  label: string;
  /** Shown as text on the timeline ("€38,000", "Proposal"…), not raw values. */
  from: string;
  to: string;
  /** Tag lists (industries, keywords): just what was added and removed, not both whole lists. */
  added?: string[];
  removed?: string[];
}

export type ActivityKind = 'created' | 'changed' | 'comment' | 'note' | 'task' | 'converted' | 'file' | 'email' | 'message' | 'call' | 'meeting';

/**
 * A meeting with the record's person on its timeline (from the person's calendar): what, when, where, who. The
 * meeting itself stays in the calendar; a change to it replaces the entry.
 */
export interface TimelineMeeting {
  /** The meeting's iCalendar UID: one entry per meeting. */
  uid: string;
  title: string;
  /** ISO instants (or days, for all-day). */
  start: string;
  end: string;
  allDay?: boolean;
  where?: string;
  online?: boolean;
  people: EmailParty[];
  /** Repeats (in words). */
  repeats?: string;
  cancelled?: boolean;
  /** Taken off the timeline: kept without anything else, only so it isn't put back. */
  removed?: boolean;
}

export interface EmailParty {
  name: string;
  address: string;
}

/**
 * An email on a record's timeline: who wrote to whom, and what the email
 * itself says (without the earlier emails it quotes). The whole email stays in
 * the mailbox it came from.
 */
export interface TimelineEmail {
  /** Received from them, or sent by the person whose mailbox it's in. */
  direction: 'in' | 'out';
  from: EmailParty;
  to: EmailParty[];
  cc?: EmailParty[];
  subject: string;
  /** The email's own id (Message-ID): one entry per email, and replies join its conversation. */
  messageId: string;
  /** The conversation it belongs to (the last few Message-IDs), for replying. */
  references?: string[];
  /** Plain text, trimmed. */
  text?: string;
  /** The text was cut short (the mailbox has all of it). */
  trimmed?: boolean;
  /** Names of its attached files (the files stay in the mailbox). */
  files?: string[];
  /** Taken off the timeline: kept, without anything it said, only so it isn't put back. */
  removed?: boolean;
}

/** Where a message was written: WhatsApp (linked on the computer), or a text from the phone (Relay). */
export type MessageChannel = 'whatsapp' | 'sms';

/**
 * A WhatsApp message (or a text) on a record's timeline: who wrote, and what it
 * says. Photos, voice messages and files stay on the phone; only what they were is kept.
 */
export interface TimelineMessage {
  channel: MessageChannel;
  /** Received from them, or sent by the person whose WhatsApp or phone it's on. */
  direction: 'in' | 'out';
  /** The other person's number: digits with the country code ("4512345678"). */
  number: string;
  /** The message's own id (WhatsApp's): one entry per message. */
  messageId: string;
  /** Its words (or a photo's caption), trimmed. */
  text?: string;
  /** What else it held, in words: "Photo", "Voice message (0:12)", "Document: offer.pdf". */
  media?: string;
  /** A GIF sent from LiferOS: where it's shown from (an address on GIPHY; the GIF itself isn't stored). */
  gif?: string;
  /** A file it carried (WhatsApp): what it is. The file stays on the computer WhatsApp is linked to. */
  file?: TimelineFile;
  /** Changed by whoever wrote it after it was sent. */
  edited?: boolean;
  /** Came with WhatsApp's recent history when it was linked. */
  earlier?: boolean;
  /** Deleted for everyone, or taken off the timeline: kept without anything it said, only so it isn't put back. */
  removed?: boolean;
}

/** A file in a message: what it is, for showing it (the file itself is fetched from where it's kept). */
export interface TimelineFile {
  kind: 'image' | 'sticker' | 'video' | 'gif' | 'voice' | 'audio' | 'document';
  /** Its type, e.g. "image/jpeg" or "application/pdf". */
  type: string;
  name?: string;
  /** Bytes. */
  size?: number;
  /** How long it plays (videos, voice messages, audio). */
  seconds?: number;
}

/**
 * A phone call on a record's timeline (from the Relay app): who called whom,
 * how long it lasted, and what the person noted about it. Calls are never recorded.
 */
export interface TimelineCall {
  /** They called (in), you called (out), nobody answered (missed), or you declined it. */
  direction: 'in' | 'out' | 'missed' | 'declined';
  /** The other person's number: digits with the country code. */
  number: string;
  /** The call's own id (the phone's): one entry per call. */
  callId: string;
  /** How long it lasted (0 when it wasn't answered). */
  seconds: number;
  /** What the person noted about it, on the phone after the call or here. */
  notes?: string;
  /** Came with the phone's last 30 days when Relay was set up. */
  earlier?: boolean;
  /** Taken off the timeline: kept without anything else, only so it isn't put back. */
  removed?: boolean;
}

/** One line on a record's timeline. Only what changed is stored, never whole snapshots. */
/**
 * An AI agent that did something for a person, through one of their connections (Settings → AI connections): the
 * person stays the one who did it (actorId); this says it was their agent.
 */
export interface AgentRef {
  /** The agent's name ("Researcher"), or the connection's ("Claude Desktop"). */
  name: string;
  /** Where the agent works, when that isn't its name: "The Business". */
  via?: string;
  /** The connection it came through. */
  connectionId?: string;
}

export interface CrmActivity {
  id: string;
  spaceId: string;
  recordId: string;
  recordType: CrmRecordType;
  kind: ActivityKind;
  actorId: PersonId;
  /** Done by the person's agent, through a connection. */
  by?: AgentRef;
  at: string;
  changes?: FieldChange[];
  /** Comment text, or a short description (e.g. "Converted to deal Nordlys — …"). */
  text?: string;
  /** People @-mentioned in a comment. */
  mentions?: PersonId[];
  /** For note/task/converted/file entries: the item it refers to. */
  refId?: string;
  /** Set when a comment was changed after posting. */
  editedAt?: string;
  /** Email entries: the email (`at` is when it was sent, `actorId` whose mailbox it came from). */
  email?: TimelineEmail;
  /** Message entries: the message (`at` is when it was sent, `actorId` whose WhatsApp or phone it's from). */
  message?: TimelineMessage;
  /** Call entries: the call (`at` is when it started, `actorId` whose phone it was on). */
  call?: TimelineCall;
  /** Meeting entries: the meeting (`at` is when it starts, `actorId` whose calendar it's in). */
  meeting?: TimelineMeeting;
}

/** What a notification is about. */
export type NotificationKind = 'mention' | 'assigned' | 'task' | 'shared' | 'coach' | 'email' | 'message' | 'call' | 'reply' | 'approval' | 'access' | 'game' | 'gear' | 'crossed';

/**
 * Something an agent asked to do that needs the person's yes first (a connection that asks before anything reaches
 * other people): what it would do, and what came of it. The notification's id is the request's.
 */
export interface ApprovalRequest {
  connectionId: string;
  /** Sending an email or a message to someone (send_mail: any email, from Mail), starting a campaign, sharing a space, a page or a board, running a flow (or letting it run), or scheduling or posting a social post. */
  action: 'send_email' | 'send_message' | 'send_mail' | 'start_campaign' | 'share_space' | 'share_page' | 'share_board' | 'run_flow' | 'publish_post' | 'send_invite';
  /** Who it reaches, as shown: "Ingrid Halvorsen <ingrid@…>", "Ingrid Halvorsen (+47 400 00 101)", "42 people", "Sam". */
  to: string;
  /** Sends: where it goes, an email address or a phone number (digits with the country code). */
  address?: string;
  channel?: 'email' | 'whatsapp' | 'sms';
  subject?: string;
  text: string;
  /** What's needed to do it when the person says yes (ids, a time). */
  details?: Record<string, string>;
  state: 'waiting' | 'sending' | 'sent' | 'declined' | 'failed';
  /** Why it didn't go, in words. */
  problem?: string;
  decidedAt?: string;
}

/** Something that happened for one person: mentioned, assigned, shared with, answered. Private to them. */
export interface CrmNotification {
  id: string;
  /** Who it's for. */
  personId: PersonId;
  spaceId: string;
  kind: NotificationKind;
  /** Who did it ("career-coach" for the Career coach). */
  actorId: PersonId;
  recordId?: string;
  recordType?: CrmRecordType;
  /** The line shown after the actor's name, e.g. "mentioned you on Arcfield". */
  text: string;
  /** A short quote, e.g. the comment. */
  excerpt?: string;
  at: string;
  readAt?: string;
  /** From the person's agent (actorId is then "agent"). */
  agent?: AgentRef;
  /** An agent's request that waits for the person's yes. */
  approval?: ApprovalRequest;
}

/** A file attached to a record. Its contents are stored apart and only read when opened. */
export interface CrmFile {
  id: string;
  spaceId: string;
  recordId: string;
  recordType: CrmRecordType;
  name: string;
  /** Bytes. */
  size: number;
  /** MIME type. */
  type: string;
  ownerId: PersonId;
  createdAt: string;
  updatedAt: string;
}

export interface CrmNote {
  id: string;
  spaceId: string;
  /** The lead/deal/contact/organization it belongs to; undefined for a loose note. */
  recordId?: string;
  recordType?: CrmRecordType;
  title: string;
  content: string;
  ownerId: PersonId;
  /** Written by the person's agent. */
  by?: AgentRef;
  createdAt: string;
  updatedAt: string;
}

export type TaskStatus = 'backlog' | 'todo' | 'in-progress' | 'done' | 'canceled';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface CrmTask {
  id: string;
  spaceId: string;
  recordId?: string;
  recordType?: CrmRecordType;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** "YYYY-MM-DD". */
  dueDate?: string;
  assigneeId?: PersonId;
  ownerId: PersonId;
  /** Added by the person's agent. */
  by?: AgentRef;
  createdAt: string;
  updatedAt: string;
}

// ---- Campaigns (Mailjet) ---------------------------------------------------------

/** Business campaigns go to people who agreed and business contacts; consumer campaigns only to people who agreed. */
export type CampaignAudience = 'business' | 'consumer';
export type CampaignStatus = 'draft' | 'scheduled' | 'running' | 'done' | 'stopped';
/** Who a follow-up goes to, of the people still in the campaign (anyone who replied, unsubscribed or bounced is out). */
export type FollowUpWho = 'everyone' | 'not-opened' | 'not-clicked';

/** One email of a campaign: the first, or a follow-up some days after the one before. */
export interface CampaignStep {
  id: string;
  /** Follow-ups: days after the previous email went out. */
  afterDays: number;
  /** Follow-ups: who gets it. */
  who: FollowUpWho;
  subject: string;
  /** With blanks as they read ("[First name]", lib/crm/emails.ts), filled in for each person. */
  html: string;
  /** When it went out (to everyone it was for). */
  sentAt?: string;
}

/** What happened to one campaign email for one person (Mailjet's status, in LiferOS's words). */
export type DeliveryStatus = 'sent' | 'opened' | 'clicked' | 'bounced' | 'spam' | 'unsubscribed' | 'blocked' | 'failed';

export interface CampaignDelivery {
  status: DeliveryStatus;
  /** Mailjet's id for the message (its results are found by it). */
  messageId?: string;
  at: string;
  /** Why it failed or was blocked, in plain words. */
  why?: string;
}

/** One person a campaign goes to: fixed when the first email goes out. */
export interface CampaignRecipient {
  recordId: string;
  recordType: 'lead' | 'contact';
  email: string;
  /** By step id. */
  deliveries: Record<string, CampaignDelivery>;
  /** When they answered (a follow-up isn't sent to someone who replied). */
  repliedAt?: string;
  /** Out of the campaign: no more follow-ups. */
  stopped?: 'unsubscribed' | 'bounced' | 'replied' | 'spam';
}

/**
 * An email campaign: one email, or a sequence with follow-ups, to a group of
 * leads or contacts, sent through Mailjet with its owner's keys (kept on their
 * device). Results come back from Mailjet while LiferOS is open.
 */
export interface CrmCampaign {
  id: string;
  spaceId: string;
  /** Who made it, and whose Mailjet account sends it. */
  ownerId: PersonId;
  name: string;
  audience: CampaignAudience;
  recordType: 'lead' | 'contact';
  /** The saved view it goes to (none: everyone of that type in the space). Its filters are copied when it goes out. */
  viewId?: string;
  filters: ViewFilter[];
  from: EmailParty;
  /** Open and click tracking (on unless switched off). */
  track: boolean;
  steps: CampaignStep[];
  status: CampaignStatus;
  /** When the first email goes out (scheduled). */
  sendAt?: string;
  recipients: CampaignRecipient[];
  /** When Mailjet was last asked for results. */
  checkedAt?: string;
  /** The last thing that went wrong while sending or checking, in plain words. */
  problem?: string;
  createdAt: string;
  updatedAt: string;
}

// ---- Views ---------------------------------------------------------------------

export type ViewType = 'list' | 'kanban' | 'group';

export type FilterOperator =
  | 'contains'
  | 'not-contains'
  | 'is'
  | 'is-not'
  | 'is-set'
  | 'is-not-set'
  | 'gt'
  | 'lt'
  | 'before'
  | 'after'
  | 'last-days'
  | 'next-days';

export interface ViewFilter {
  field: string;
  op: FilterOperator;
  value?: string;
}

export interface ViewSort {
  field: string;
  dir: 'asc' | 'desc';
}

/** How a list is shown: its filters, sort, columns and layout. */
export interface ViewSettings {
  viewType: ViewType;
  filters: ViewFilter[];
  sort: ViewSort[];
  columns: string[];
  /** Group by / Kanban: the field whose values become the groups or columns. */
  groupBy?: string;
  /** Kanban: extra fields shown on each card. */
  cardFields?: string[];
}

/** A named, saved view. Personal by default; pinned views appear in the CRM sidebar. */
export interface CrmView extends ViewSettings {
  id: string;
  spaceId: string;
  recordType: CrmRecordType;
  ownerId: PersonId;
  name: string;
  pinned: boolean;
  /** Visible to everyone who can see the space. */
  shared: boolean;
  createdAt: string;
  updatedAt: string;
}
