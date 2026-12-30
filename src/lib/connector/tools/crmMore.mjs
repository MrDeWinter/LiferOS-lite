// The rest of the CRM's tools (area `crm`, see ../areas.mjs and crm.mjs): spaces and sharing, converting leads,
// deal products, notes, conversations, files, email templates, campaigns, saved views, the dashboard,
// notifications, space settings, and the job search. Same rules as crm.mjs: `needs` are all required.

import { RECORD_PARTS } from '../areas.mjs';

const id = (what = 'record') => ({ type: 'string', description: `The ${what}’s id.` });
const spaceId = { type: 'string', description: 'A space id, from crm_list_spaces.' };
const type = { type: 'string', enum: RECORD_PARTS, description: 'lead, deal, contact, organization, or application.' };
const read = { readOnlyHint: true };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const outward = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const filters = {
  type: 'array',
  description:
    'Filters, all of which a record must match: {"field": a field key (crm_describe_fields), "op": contains, not-contains, is, is-not, is-set, is-not-set, gt, lt, before, after, last-days or next-days, "value": text, a number, a date YYYY-MM-DD, or a number of days}.',
  items: obj({ field: { type: 'string' }, op: { type: 'string' }, value: { type: 'string' } }, ['field', 'op']),
};
const BLANKS = 'Blanks are written as they read and filled in for each person: [First name], [Last name], [Full name], [Organization], [Deal], [Job], [My name], [My first name].';
const steps = {
  type: 'array',
  description: 'The emails: the first, then follow-ups. Each has a subject and a body (plain text; blank lines start new paragraphs), and follow-ups say after how many days (afterDays) and to whom (who).',
  items: obj(
    {
      subject: { type: 'string' },
      body: { type: 'string' },
      afterDays: { type: 'integer', minimum: 1, maximum: 60, description: 'Follow-ups: days after the email before.' },
      who: { type: 'string', enum: ['everyone', 'not-opened', 'not-clicked'], description: 'Follow-ups: everyone still in, only who didn’t open, or only who didn’t click.' },
    },
    ['subject', 'body'],
  ),
};
const jobFilters = {
  q: { type: 'string', description: 'A role or words, e.g. "Account executive".' },
  regions: { type: 'array', items: { type: 'string' }, description: 'Regions: eu, uk, global (anywhere), and so on.' },
  countries: { type: 'array', items: { type: 'string' }, description: 'ISO country codes, e.g. nl, de.' },
  cities: { type: 'array', items: { type: 'string' } },
  workModes: { type: 'array', items: { type: 'string', enum: ['remote', 'hybrid', 'onsite'] } },
  seniority: { type: 'array', items: { type: 'string' }, description: 'junior, middle, senior, lead…' },
  postedWithinDays: { type: 'integer', minimum: 1, maximum: 365 },
  freshOnly: { type: 'boolean', description: 'Leave out old and always-open postings (on when left out).' },
};

export const CRM_MORE_TOOLS = [
  // ---- People and spaces ---------------------------------------------------------------------------------
  {
    name: 'crm_list_people',
    title: 'People to work with',
    description: 'The people in LiferOS the person works with, and their role in each space this connection may use: for assigning records and tasks, mentioning, and sharing.',
    needs: ['spaces.read'],
    annotations: read,
    inputSchema: obj({ spaceId }),
  },
  {
    name: 'crm_create_space',
    title: 'Add a space',
    description: 'Adds a CRM space of the person’s own: a sales pipeline, or a job search. It starts private, with the usual stages.',
    needs: ['spaces.create'],
    annotations: write,
    inputSchema: obj(
      { name: { type: 'string' }, kind: { type: 'string', enum: ['sales', 'jobs'] }, icon: { type: 'string', description: 'One emoji (optional).' }, currency: { type: 'string', description: 'A currency code, e.g. EUR (the person’s own when left out).' } },
      ['name', 'kind'],
    ),
  },
  {
    name: 'crm_update_space',
    title: 'Rename a space',
    description: 'Changes a space’s name, emoji or currency. Only in spaces the person owns or administers.',
    needs: ['spaces.edit'],
    annotations: change,
    inputSchema: obj({ spaceId, name: { type: 'string' }, icon: { type: 'string' }, currency: { type: 'string' } }, ['spaceId']),
  },
  {
    name: 'crm_delete_space',
    title: 'Delete a space',
    description: 'Deletes a space the person owns, with everything in it. It can’t be undone: only when the person asked for it.',
    needs: ['spaces.delete'],
    annotations: remove,
    inputSchema: obj({ spaceId }, ['spaceId']),
  },
  {
    name: 'crm_share_space',
    title: 'Share a space',
    description:
      'Shares a space with someone in LiferOS (crm_list_people), changes their role, or stops sharing it (role "none"): viewer looks and comments, editor also adds and changes, admin also shares and sets the space up. Depending on this connection it’s done at once or first goes to the person for approval (see get_request).',
    needs: ['spaces.read', 'sharing'],
    annotations: outward,
    inputSchema: obj({ spaceId, person: { type: 'string', description: 'Their name, as crm_list_people gives it.' }, role: { type: 'string', enum: ['viewer', 'editor', 'admin', 'none'] } }, ['spaceId', 'person', 'role']),
  },

  // ---- Records: converting, products --------------------------------------------------------------------
  {
    name: 'crm_convert_lead',
    title: 'Convert a lead into a deal',
    description:
      'Turns a qualified lead into a deal, as the person would: its company and contact are found or added, the deal starts in the first stage, everything is linked, and the lead is marked converted. Its emails and messages then belong to the contact.',
    needs: ['lead.edit', 'deal.create'],
    annotations: write,
    inputSchema: obj(
      {
        leadId: id('lead'),
        dealName: { type: 'string', description: 'The deal’s name (the company’s name and “deal” when left out).' },
        organization: { type: 'string', description: 'An existing company’s id, "new" to add one from the lead, or "none". Left out: the company with the lead’s company name if there is one, else a new one.' },
        contact: { type: 'string', description: 'An existing contact’s id, or "new" to add one from the lead. Left out: the contact with the lead’s email if there is one, else a new one.' },
      },
      ['leadId'],
    ),
  },
  {
    name: 'crm_set_deal_products',
    title: 'A deal’s products',
    description: 'Sets the products and services on a deal (each with a quantity, a unit price and a discount); the deal’s value becomes their total, and new products are remembered in the space’s catalogue.',
    needs: ['deal.edit'],
    annotations: change,
    inputSchema: obj(
      {
        dealId: id('deal'),
        products: {
          type: 'array',
          items: obj({ name: { type: 'string' }, quantity: { type: 'number', minimum: 0 }, unitPrice: { type: 'number', minimum: 0 }, discountPercent: { type: 'number', minimum: 0, maximum: 100 } }, ['name', 'unitPrice']),
        },
      },
      ['dealId', 'products'],
    ),
  },

  // ---- Notes and tasks ----------------------------------------------------------------------------------
  {
    name: 'crm_list_notes',
    title: 'Notes',
    description: 'Notes, newest first: one record’s, or all of a space’s (loose notes too).',
    needs: ['notes.read'],
    annotations: read,
    inputSchema: obj({ recordId: id(), spaceId, limit: { type: 'integer', minimum: 1, maximum: 100 } }),
  },
  {
    name: 'crm_update_note',
    title: 'Change a note',
    description: 'Changes a note’s title or text.',
    needs: ['notes.edit'],
    annotations: change,
    inputSchema: obj({ id: id('note'), title: { type: 'string' }, content: { type: 'string' } }, ['id']),
  },
  {
    name: 'crm_delete_note',
    title: 'Delete a note',
    description: 'Deletes a note. Only when the person asked for it.',
    needs: ['notes.delete'],
    annotations: remove,
    inputSchema: obj({ id: id('note') }, ['id']),
  },
  {
    name: 'crm_delete_task',
    title: 'Delete a task',
    description: 'Deletes a task (to finish one, set it done with crm_update_task instead).',
    needs: ['notes.delete'],
    annotations: remove,
    inputSchema: obj({ id: id('task') }, ['id']),
  },

  // ---- Conversations ------------------------------------------------------------------------------------
  {
    name: 'crm_list_conversations',
    title: 'Emails, messages and calls',
    description: 'A record’s emails, WhatsApp messages, texts and calls, newest first, with their words (an email’s new part, without the quoted earlier ones). A deal or company includes its people’s.',
    needs: ['records.read', 'conversations.read'],
    annotations: read,
    inputSchema: obj({ recordId: id(), kind: { type: 'string', enum: ['all', 'email', 'message', 'call'] }, limit: { type: 'integer', minimum: 1, maximum: 100 } }, ['recordId']),
  },

  // ---- Files --------------------------------------------------------------------------------------------
  {
    name: 'crm_list_files',
    title: 'Files on a record',
    description: 'The files attached to a record: name, kind, size, when.',
    needs: ['records.read', 'files.read'],
    annotations: read,
    inputSchema: obj({ recordId: id() }, ['recordId']),
  },
  {
    name: 'crm_read_file',
    title: 'Read a file',
    description: 'A file’s text: plain text, Markdown, CSV, JSON and HTML as they are, PDFs and Word documents as their text. Pictures and other files can’t be read as text.',
    needs: ['files.read'],
    annotations: read,
    inputSchema: obj({ id: id('file'), maxChars: { type: 'integer', minimum: 100, maximum: 100000, description: 'At most this many characters (20,000 when left out).' } }, ['id']),
  },
  {
    name: 'crm_attach_file',
    title: 'Attach a file',
    description: 'Attaches a text file you write (for example research as Markdown) to a record; it shows on the record’s Files tab and timeline.',
    needs: ['files.create'],
    annotations: write,
    inputSchema: obj({ recordId: id(), name: { type: 'string', description: 'A file name, e.g. "research.md".' }, content: { type: 'string', description: 'The file’s text (at most 1 MB).' } }, ['recordId', 'name', 'content']),
  },
  {
    name: 'crm_delete_file',
    title: 'Delete a file',
    description: 'Deletes a file from a record. Only when the person asked for it.',
    needs: ['files.delete'],
    annotations: remove,
    inputSchema: obj({ id: id('file') }, ['id']),
  },

  // ---- Email templates ----------------------------------------------------------------------------------
  {
    name: 'crm_list_templates',
    title: 'Email templates',
    description: `A space’s email templates (all spaces’ when left out): name, subject, and which blanks they use. ${BLANKS}`,
    needs: ['templates.read'],
    annotations: read,
    inputSchema: obj({ spaceId }),
  },
  {
    name: 'crm_get_template',
    title: 'One email template',
    description: 'An email template’s subject and text.',
    needs: ['templates.read'],
    annotations: read,
    inputSchema: obj({ id: id('template') }, ['id']),
  },
  {
    name: 'crm_fill_template',
    title: 'A template filled in for someone',
    description: 'An email template with its blanks filled in for a record (a lead, contact, deal or application), ready to send with crm_send_email; blanks nothing is known for are listed.',
    needs: ['templates.read', 'records.read'],
    annotations: read,
    inputSchema: obj({ id: id('template'), recordId: id() }, ['id', 'recordId']),
  },
  {
    name: 'crm_create_template',
    title: 'Add an email template',
    description: `Adds an email template to a space, for everyone in it. ${BLANKS}`,
    needs: ['templates.create'],
    annotations: write,
    inputSchema: obj({ spaceId, name: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string', description: 'Plain text; blank lines start new paragraphs.' } }, ['spaceId', 'name', 'subject', 'body']),
  },
  {
    name: 'crm_update_template',
    title: 'Change an email template',
    description: 'Changes an email template’s name, subject or text.',
    needs: ['templates.edit'],
    annotations: change,
    inputSchema: obj({ id: id('template'), name: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } }, ['id']),
  },
  {
    name: 'crm_delete_template',
    title: 'Delete an email template',
    description: 'Deletes an email template. Only when the person asked for it.',
    needs: ['templates.delete'],
    annotations: remove,
    inputSchema: obj({ id: id('template') }, ['id']),
  },

  // ---- Campaigns ----------------------------------------------------------------------------------------
  {
    name: 'crm_list_campaigns',
    title: 'Campaigns',
    description: 'A space’s email campaigns (all spaces’ when left out): name, state, who they go to, and how they did so far.',
    needs: ['campaigns.read'],
    annotations: read,
    inputSchema: obj({ spaceId }),
  },
  {
    name: 'crm_get_campaign',
    title: 'One campaign',
    description: 'A campaign in full: its emails, who it goes to and who it leaves out (and why: no email, unsubscribed, not asked…), its state, and its results per email (sent, opened, clicked, bounced, unsubscribed, replied).',
    needs: ['campaigns.read'],
    annotations: read,
    inputSchema: obj({ id: id('campaign') }, ['id']),
  },
  {
    name: 'crm_create_campaign',
    title: 'Draft a campaign',
    description:
      `Drafts an email campaign in a sales space: one email or a sequence with follow-ups, to the leads or contacts of a saved view (or all of them). Business campaigns go to people who agreed and business contacts; consumer campaigns only to people who agreed; never to unsubscribed people. It stays a draft until it’s started (crm_start_campaign). ${BLANKS}`,
    needs: ['campaigns.create'],
    annotations: write,
    inputSchema: obj(
      {
        spaceId,
        name: { type: 'string' },
        audience: { type: 'string', enum: ['business', 'consumer'] },
        recordType: { type: 'string', enum: ['lead', 'contact'] },
        viewId: { type: 'string', description: 'A saved view of those records (crm_list_views); everyone of that type when left out.' },
        steps,
        track: { type: 'boolean', description: 'Open and click tracking (on when left out).' },
      },
      ['spaceId', 'name', 'audience', 'recordType', 'steps'],
    ),
  },
  {
    name: 'crm_update_campaign',
    title: 'Change a draft campaign',
    description: 'Changes a campaign that hasn’t gone out yet: its name, audience, group, emails or tracking.',
    needs: ['campaigns.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: id('campaign'),
        name: { type: 'string' },
        audience: { type: 'string', enum: ['business', 'consumer'] },
        recordType: { type: 'string', enum: ['lead', 'contact'] },
        viewId: { type: 'string', description: 'A saved view, or "" for everyone of that type.' },
        steps,
        track: { type: 'boolean' },
      },
      ['id'],
    ),
  },
  {
    name: 'crm_start_campaign',
    title: 'Send or schedule a campaign',
    description:
      'Starts a campaign: its first email goes out now, or at a set time, through the person’s Mailjet account; follow-ups go out while LiferOS is open. Depending on this connection it starts at once or first goes to the person for approval (see get_request).',
    needs: ['campaigns.edit', 'sending'],
    annotations: outward,
    inputSchema: obj({ id: id('campaign'), sendAt: { type: 'string', description: 'When, as an ISO date and time; now when left out.' } }, ['id']),
  },
  {
    name: 'crm_stop_campaign',
    title: 'Stop a campaign',
    description: 'Stops a campaign: no more follow-ups go out. What was sent stays sent, and its results keep coming in.',
    needs: ['campaigns.edit'],
    annotations: change,
    inputSchema: obj({ id: id('campaign') }, ['id']),
  },
  {
    name: 'crm_delete_campaign',
    title: 'Delete a campaign',
    description: 'Deletes a campaign with its results (emails already sent stay sent). Only when the person asked for it.',
    needs: ['campaigns.delete'],
    annotations: remove,
    inputSchema: obj({ id: id('campaign') }, ['id']),
  },

  // ---- Saved views --------------------------------------------------------------------------------------
  {
    name: 'crm_list_views',
    title: 'Saved views',
    description: 'Saved views of a space’s records: the person’s own and the ones shared with the space, with their filters. Use one with crm_list_records (viewId).',
    needs: ['views.read'],
    annotations: read,
    inputSchema: obj({ spaceId, type }, ['spaceId']),
  },
  {
    name: 'crm_create_view',
    title: 'Save a view',
    description: 'Saves a view of a record type in a space: its filters, sort and columns, as a list, board or groups. Pinned views show in the CRM’s sidebar; shared ones are seen by everyone in the space.',
    needs: ['views.create'],
    annotations: write,
    inputSchema: obj(
      {
        spaceId,
        type,
        name: { type: 'string' },
        filters,
        sort: { type: 'array', items: obj({ field: { type: 'string' }, dir: { type: 'string', enum: ['asc', 'desc'] } }, ['field', 'dir']) },
        columns: { type: 'array', items: { type: 'string' }, description: 'Field keys to show (the usual ones when left out).' },
        viewType: { type: 'string', enum: ['list', 'kanban', 'group'] },
        groupBy: { type: 'string', description: 'For a board or groups: the field whose values are the columns.' },
        pinned: { type: 'boolean' },
        shared: { type: 'boolean' },
      },
      ['spaceId', 'type', 'name'],
    ),
  },
  {
    name: 'crm_update_view',
    title: 'Change a saved view',
    description: 'Changes a saved view the person made: its name, filters, sort, columns, layout, pinned or shared.',
    needs: ['views.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: id('view'),
        name: { type: 'string' },
        filters,
        sort: { type: 'array', items: obj({ field: { type: 'string' }, dir: { type: 'string', enum: ['asc', 'desc'] } }, ['field', 'dir']) },
        columns: { type: 'array', items: { type: 'string' } },
        viewType: { type: 'string', enum: ['list', 'kanban', 'group'] },
        groupBy: { type: 'string' },
        pinned: { type: 'boolean' },
        shared: { type: 'boolean' },
      },
      ['id'],
    ),
  },
  {
    name: 'crm_delete_view',
    title: 'Delete a saved view',
    description: 'Deletes a saved view the person made.',
    needs: ['views.delete'],
    annotations: remove,
    inputSchema: obj({ id: id('view') }, ['id']),
  },

  // ---- Dashboard and notifications ----------------------------------------------------------------------
  {
    name: 'crm_dashboard',
    title: 'Dashboard',
    description:
      'A space’s numbers, as its dashboard shows them. Sales: open pipeline, expected value, new leads, won and lost, win rate, average deal, days to close, overdue tasks, pipeline by stage and by owner, forecast, funnel, lost reasons, lead sources, trend. Job search: applications, reply rate, interviews, offers, typical wait, funnel, missing skills.',
    needs: ['dashboard.read'],
    annotations: read,
    inputSchema: obj({ spaceId, range: { type: 'string', enum: ['7d', '30d', '90d', 'year', 'all'], description: '30d when left out.' }, mine: { type: 'boolean', description: 'Only the person’s own records.' } }, ['spaceId']),
  },
  {
    name: 'crm_list_notifications',
    title: 'Notifications',
    description: 'The person’s CRM notifications, newest first: mentions, assignments, tasks due, shares, emails and messages from CRM people, missed calls, and requests waiting for approval.',
    needs: ['notifications.read'],
    annotations: read,
    inputSchema: obj({ unreadOnly: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 100 } }),
  },
  {
    name: 'crm_mark_notifications_read',
    title: 'Mark notifications read',
    description: 'Marks notifications read: the ones given, or all of them.',
    needs: ['notifications.edit'],
    annotations: change,
    inputSchema: obj({ ids: { type: 'array', items: { type: 'string' } } }),
  },

  // ---- Space settings -----------------------------------------------------------------------------------
  {
    name: 'crm_get_space_settings',
    title: 'How a space is set up',
    description: 'A space’s set-up: its own fields, the stages of its leads, deals and applications, its lists (sources, industries, lost reasons), record page layouts, assignment rules, reply targets, and product catalogue.',
    needs: ['settings.read'],
    annotations: read,
    inputSchema: obj({ spaceId }, ['spaceId']),
  },
  {
    name: 'crm_save_custom_field',
    title: 'Add or change a field',
    description:
      'Adds a field to a record type in a space, or changes one (with its id). Kinds: text, longText, number, money, date, choice (with choices), tags, yesNo, email, phone, url, person, record (with linkTo). Renamed choices are renamed on every record. Only in spaces the person owns or administers.',
    needs: ['settings.edit'],
    annotations: change,
    inputSchema: obj(
      {
        spaceId,
        field: obj(
          {
            id: { type: 'string', description: 'Only to change an existing field.' },
            type,
            label: { type: 'string' },
            kind: { type: 'string', enum: ['text', 'longText', 'number', 'money', 'date', 'choice', 'tags', 'yesNo', 'email', 'phone', 'url', 'person', 'record'] },
            choices: { type: 'array', items: { type: 'string' } },
            linkTo: type,
            onAdd: { type: 'boolean', description: 'Asked for when a record is added.' },
          },
          ['type', 'label', 'kind'],
        ),
        renames: { type: 'object', additionalProperties: { type: 'string' }, description: 'Choices renamed, old → new.' },
      },
      ['spaceId', 'field'],
    ),
  },
  {
    name: 'crm_delete_custom_field',
    title: 'Delete a field',
    description: 'Deletes one of a space’s own fields, with its values on every record (the answer says how many). Only when the person asked for it.',
    needs: ['settings.edit'],
    annotations: remove,
    inputSchema: obj({ spaceId, fieldId: { type: 'string' } }, ['spaceId', 'fieldId']),
  },
  {
    name: 'crm_set_stages',
    title: 'Stages',
    description:
      'Sets the stages of a space’s leads, deals or applications, in order: each with a label, an outcome (open, won or lost), a colour and, for deals, a probability. Keep an existing stage’s id to keep it; records in a stage taken out move to the one given in moves (or the first open one).',
    needs: ['settings.edit'],
    annotations: change,
    inputSchema: obj(
      {
        spaceId,
        type: { type: 'string', enum: ['lead', 'deal', 'application'] },
        stages: {
          type: 'array',
          items: obj(
            {
              id: { type: 'string' },
              label: { type: 'string' },
              outcome: { type: 'string', enum: ['open', 'won', 'lost'] },
              color: { type: 'string', enum: ['gray', 'blue', 'indigo', 'purple', 'teal', 'green', 'amber', 'orange', 'red', 'pink'] },
              probability: { type: 'number', minimum: 0, maximum: 100 },
            },
            ['label', 'outcome'],
          ),
        },
        moves: { type: 'object', additionalProperties: { type: 'string' }, description: 'Removed stage id → the stage id its records move to.' },
      },
      ['spaceId', 'type', 'stages'],
    ),
  },
  {
    name: 'crm_set_list',
    title: 'Sources, industries or lost reasons',
    description: 'Sets one of a space’s lists. Renamed values are renamed on records too; a value taken out of the list stays on the records that have it.',
    needs: ['settings.edit'],
    annotations: change,
    inputSchema: obj(
      { spaceId, list: { type: 'string', enum: ['sources', 'industries', 'lostReasons'] }, values: { type: 'array', items: { type: 'string' } }, renames: { type: 'object', additionalProperties: { type: 'string' } } },
      ['spaceId', 'list', 'values'],
    ),
  },
  {
    name: 'crm_set_layout',
    title: 'A record page’s layout',
    description: 'Arranges which fields a record type’s page shows, in which sections, and which it hides; sections: null goes back to the usual layout.',
    needs: ['settings.edit'],
    annotations: change,
    inputSchema: obj(
      {
        spaceId,
        type,
        sections: { type: ['array', 'null'], items: obj({ title: { type: 'string' }, fields: { type: 'array', items: { type: 'string' } } }, ['title', 'fields']) },
        hidden: { type: 'array', items: { type: 'string' } },
      },
      ['spaceId', 'type', 'sections'],
    ),
  },
  {
    name: 'crm_set_assignment_rules',
    title: 'Assignment rules',
    description: 'Sets who new leads and deals go to: rules tried in order, each for leads or deals, with conditions (filters), the people who take them, and how (turns, or whoever has the fewest open ones).',
    needs: ['settings.edit'],
    annotations: change,
    inputSchema: obj(
      {
        spaceId,
        rules: {
          type: 'array',
          items: obj(
            {
              name: { type: 'string' },
              type: { type: 'string', enum: ['lead', 'deal'] },
              conditions: filters,
              people: { type: 'array', items: { type: 'string' }, description: 'Names of people who can change the space.' },
              how: { type: 'string', enum: ['turns', 'fewest'] },
              on: { type: 'boolean' },
            },
            ['type', 'people', 'how'],
          ),
        },
      },
      ['spaceId', 'rules'],
    ),
  },
  {
    name: 'crm_set_reply_targets',
    title: 'Reply targets',
    description: 'How soon new leads should get an answer, in working hours: on or off, the hours, the working times per weekday (Sunday first; null for a day off), and holidays.',
    needs: ['settings.edit'],
    annotations: change,
    inputSchema: obj(
      {
        spaceId,
        on: { type: 'boolean' },
        hours: { type: 'number', minimum: 0.25, maximum: 500 },
        week: { type: 'array', minItems: 7, maxItems: 7, items: { type: ['object', 'null'], properties: { start: { type: 'string' }, end: { type: 'string' } } } },
        holidays: { type: 'array', items: obj({ date: { type: 'string' }, name: { type: 'string' } }, ['date']) },
      },
      ['spaceId', 'on'],
    ),
  },

  // ---- Job search ---------------------------------------------------------------------------------------
  {
    name: 'crm_get_job_profile',
    title: 'Job search profile',
    description: 'What the person is looking for in a job-search space: roles, skills, places, how they work, seniority, minimum salary, deal-breakers, CVs (with their text when asked) and saved searches.',
    needs: ['jobs.read'],
    annotations: read,
    inputSchema: obj({ spaceId, withCvText: { type: 'boolean' } }, ['spaceId']),
  },
  {
    name: 'crm_update_job_profile',
    title: 'Change the job search profile',
    description: 'Changes what the person is looking for (only what’s given changes). Deal-breaker rules: onsite, hybrid, not-open-to-me, relocation, no-visa, clearance, no-pay, contract, part-time.',
    needs: ['jobs.edit'],
    annotations: change,
    inputSchema: obj(
      {
        spaceId,
        targetRoles: { type: 'array', items: { type: 'string' } },
        skills: { type: 'array', items: { type: 'string' } },
        regions: { type: 'array', items: { type: 'string' } },
        countries: { type: 'array', items: { type: 'string' } },
        homeCountry: { type: 'string' },
        cities: { type: 'array', items: { type: 'string' } },
        workModes: { type: 'array', items: { type: 'string', enum: ['remote', 'hybrid', 'onsite'] } },
        seniority: { type: 'array', items: { type: 'string' } },
        minSalary: { type: ['object', 'null'], properties: { amount: { type: 'number' }, currency: { type: 'string' } } },
        dealBreakers: { type: 'array', items: { type: 'string' } },
        dealBreakerRules: { type: 'array', items: { type: 'string' } },
        matchThreshold: { type: 'integer', minimum: 0, maximum: 100 },
      },
      ['spaceId'],
    ),
  },
  {
    name: 'crm_add_cv',
    title: 'Add a CV',
    description: 'Adds a CV to a job-search profile, as plain text or in parts (JSON Resume’s shape: basics; work with name (the employer), position, startDate and endDate as YYYY or YYYY-MM (no endDate: still there) and highlights; education, skills, languages and the rest; own: [{ title, items }] for sections of their own). Its text and skills follow by themselves. A variant names the CV it was made from (variantOf) and what it is for (purpose). Never invent experience: only what the person gave you.',
    needs: ['jobs.create'],
    annotations: write,
    inputSchema: obj(
      {
        spaceId,
        name: { type: 'string' },
        text: { type: 'string' },
        parts: { type: 'object', description: 'The CV in JSON Resume’s shape, instead of text.' },
        purpose: { type: 'string' },
        variantOf: { type: 'string', description: 'The id of the CV it was made from.' },
        main: { type: 'boolean', description: 'Make it the main CV.' },
      },
      ['spaceId', 'name'],
    ),
  },
  {
    name: 'crm_update_cv',
    title: 'Change a CV',
    description: 'Changes a CV on a job-search profile: its name, what it is for, whether it is the main CV, and its parts (a CV in parts; they replace all its parts) or its text (a CV kept as text). Only what’s given changes. Never invent experience: only what the person gave you or asked for.',
    needs: ['jobs.edit'],
    annotations: change,
    inputSchema: obj({ spaceId, cvId: { type: 'string' }, name: { type: 'string' }, purpose: { type: 'string' }, main: { type: 'boolean' }, parts: { type: 'object' }, text: { type: 'string' } }, ['spaceId', 'cvId']),
  },
  {
    name: 'crm_delete_cv',
    title: 'Delete a CV',
    description: 'Deletes a CV from a job-search profile. Only when the person asked for it.',
    needs: ['jobs.delete'],
    annotations: remove,
    inputSchema: obj({ spaceId, cvId: { type: 'string' } }, ['spaceId', 'cvId']),
  },
  {
    name: 'crm_check_cv',
    title: 'Check a CV',
    description: 'LiferOS’s CV check, by rules only (no AI), out of 100: whether programs can read it, a job’s skills and words (with applicationId), results and numbers, shape and length, with what to fix first and why. Checks one CV (cvId), every CV on the profile, or a draft given as text (check a CV you wrote before handing it over).',
    needs: ['jobs.read'],
    annotations: read,
    inputSchema: obj({ spaceId, cvId: { type: 'string' }, applicationId: id('application'), text: { type: 'string', description: 'A CV’s text to check instead of a saved CV.' } }, ['spaceId']),
  },
  {
    name: 'crm_find_jobs',
    title: 'Find jobs',
    description: 'Searches real, open jobs (freehire) for a job-search space, each with its match to the person’s profile (0–100) and the reasons. Left-out filters come from the profile.',
    needs: ['jobs.read'],
    annotations: read,
    inputSchema: obj({ spaceId, ...jobFilters, offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, ['spaceId']),
  },
  {
    name: 'crm_save_job',
    title: 'Keep a job',
    description: 'Keeps a job found with crm_find_jobs as an application (Saved), with its company added to the CRM. A job that’s already there isn’t added twice.',
    needs: ['jobs.read', 'application.create'],
    annotations: write,
    inputSchema: obj({ spaceId, jobId: { type: 'string', description: 'The job’s id, from crm_find_jobs.' } }, ['spaceId', 'jobId']),
  },
  {
    name: 'crm_save_search',
    title: 'Save a job search',
    description: 'Saves a job search, checked for new jobs when the job search is opened (new ones above the match threshold arrive as suggestions).',
    needs: ['jobs.create'],
    annotations: write,
    inputSchema: obj({ spaceId, name: { type: 'string' }, ...jobFilters }, ['spaceId', 'name']),
  },
  {
    name: 'crm_delete_search',
    title: 'Delete a saved job search',
    description: 'Deletes a saved job search.',
    needs: ['jobs.delete'],
    annotations: remove,
    inputSchema: obj({ spaceId, searchId: { type: 'string' } }, ['spaceId', 'searchId']),
  },
  {
    name: 'crm_save_cover_letter',
    title: 'Write the cover letter',
    description: 'Writes or changes the cover letter on a job application (its CV & letter tab), which the person downloads in their CV’s look and sends themselves. Only facts from the person’s CV; LiferOS never sends it. Only what’s given changes, except the body, which is the whole letter (a blank line between paragraphs).',
    needs: ['application.edit'],
    annotations: change,
    inputSchema: obj(
      {
        applicationId: id('application'),
        body: { type: 'string' },
        to: { type: 'string', description: 'Who it’s to, a line each.' },
        subject: { type: 'string' },
        greeting: { type: 'string' },
        closing: { type: 'string' },
      },
      ['applicationId', 'body'],
    ),
  },
  {
    name: 'crm_save_interview',
    title: 'An interview round',
    description: 'Adds an interview round to an application, or changes one (with its id): its kind, when, who with, preparation, debrief and how it went. A round with a date gets a reminder task, and the first one moves the application to Interviewing.',
    needs: ['application.edit'],
    annotations: change,
    inputSchema: obj(
      {
        applicationId: id('application'),
        id: { type: 'string', description: 'Only to change an existing round.' },
        kind: { type: 'string', enum: ['call', 'video', 'onsite', 'assignment', 'final', 'other'] },
        at: { type: 'string', description: 'Local date and time, e.g. 2026-10-03T14:00.' },
        withContactIds: { type: 'array', items: { type: 'string' } },
        withNames: { type: 'string' },
        prep: { type: 'string' },
        debrief: { type: 'string' },
        outcome: { type: 'string', enum: ['upcoming', 'waiting', 'passed', 'not-passed'] },
      },
      ['applicationId'],
    ),
  },
  {
    name: 'crm_save_offer',
    title: 'A job offer',
    description: 'Notes an offer on an application (salary, extras, start date, answer-by date, notes); it moves the application to Offer.',
    needs: ['application.edit'],
    annotations: change,
    inputSchema: obj(
      {
        applicationId: id('application'),
        salary: obj({ amount: { type: 'number' }, currency: { type: 'string' } }, ['amount']),
        salaryPeriod: { type: 'string', enum: ['year', 'month', 'day', 'hour'] },
        extras: { type: 'string' },
        startDate: { type: 'string' },
        answerBy: { type: 'string' },
        notes: { type: 'string' },
      },
      ['applicationId'],
    ),
  },
];
