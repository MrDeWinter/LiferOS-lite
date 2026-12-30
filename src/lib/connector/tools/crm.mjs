// The CRM's tools (area `crm`, see ../areas.mjs): what each one does (written for the agent that reads it), what it
// takes, and the rights it needs. `needs` are all required: `part.right` (e.g. `notes.create`), `records.right` (on
// at least one record type; each call checks the record's own type), or an outward action (`sending`, `sharing`).

import { RECORD_PARTS } from '../areas.mjs';

const id = { type: 'string', description: 'A record id, as crm_search or crm_list_records give it.' };
const spaceId = { type: 'string', description: 'A space id, from crm_list_spaces.' };
const type = { type: 'string', enum: RECORD_PARTS, description: 'lead, deal, contact, organization, or application (a job application in a job-search space).' };
const fields = {
  type: 'object',
  description:
    'Field values by field key (crm_describe_fields lists the keys of each record type). Plain values: text, numbers, dates as YYYY-MM-DD, a stage or choice by its label, money as a number in the space currency or {"amount": 1200, "currency": "EUR"}, people as "me" or their name, linked records by id, a location as {"city", "region", "country"}. An empty string clears a field.',
  additionalProperties: true,
};
const read = { readOnlyHint: true };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

export const CRM_TOOLS = [
  {
    name: 'crm_list_spaces',
    title: 'CRM spaces',
    description:
      'The CRM spaces this connection may use: each one’s id, name, kind (sales or job search), currency, and the stages of its leads and deals (or applications), in order. Start here: the other CRM tools need a space id or record ids from it.',
    needs: ['spaces.read'],
    annotations: read,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'crm_describe_fields',
    title: 'Fields of a record type',
    description:
      'The fields a record type has in a space: each field’s key, label, kind, and its choices when it has a fixed list (stages, sources, industries, a space’s own choice fields). Use the keys with crm_create_record and crm_update_record.',
    needs: ['records.read'],
    annotations: read,
    inputSchema: { type: 'object', properties: { spaceId, type }, required: ['spaceId', 'type'], additionalProperties: false },
  },
  {
    name: 'crm_search',
    title: 'Search the CRM',
    description:
      'Finds records by name, company, email, phone or website, across the spaces this connection may use. Answers short lines (id, type, name, company, stage, who it’s assigned to). Search before creating a lead or contact, so nobody is added twice.',
    needs: ['records.read'],
    annotations: read,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to look for: a name, company, email address, phone number or website.' },
        type,
        spaceId,
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'At most this many (20 when left out).' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'crm_list_records',
    title: 'List records',
    description:
      'Records of one type in a space, newest change first, with optional filters: a saved view (crm_list_views), filters on any field, a stage, only the ones assigned to the person this connection acts for, or only those changed since a date. Answers short lines; use crm_get_record for one record in full.',
    needs: ['records.read'],
    annotations: read,
    inputSchema: {
      type: 'object',
      properties: {
        spaceId,
        type,
        viewId: { type: 'string', description: 'Only the records a saved view shows (its filters), from crm_list_views.' },
        filters: {
          type: 'array',
          description: 'Filters, all of which a record must match: {"field": a field key, "op": contains, not-contains, is, is-not, is-set, is-not-set, gt, lt, before, after, last-days or next-days, "value": text, a number, a date or a number of days}.',
          items: { type: 'object', properties: { field: { type: 'string' }, op: { type: 'string' }, value: { type: 'string' } }, required: ['field', 'op'], additionalProperties: false },
        },
        stage: { type: 'string', description: 'Only records in this stage (its label, e.g. "Proposal").' },
        assignedToMe: { type: 'boolean', description: 'Only records assigned to the person this connection acts for.' },
        changedSince: { type: 'string', description: 'Only records changed on or after this date (YYYY-MM-DD).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'At most this many (25 when left out).' },
        offset: { type: 'integer', minimum: 0, description: 'Skip this many (to page through).' },
      },
      required: ['spaceId', 'type'],
      additionalProperties: false,
    },
  },
  {
    name: 'crm_get_record',
    title: 'One record in full',
    description:
      'One record with all its fields (by label), the records it’s linked to (company, contacts, deals), its open tasks and notes (when this connection may see notes), and what happened on its timeline lately: changes, comments, and, when this connection may read conversations, its emails, messages and calls.',
    needs: ['records.read'],
    annotations: read,
    inputSchema: {
      type: 'object',
      properties: { id, timeline: { type: 'integer', minimum: 0, maximum: 50, description: 'How many recent timeline entries (10 when left out).' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'crm_list_tasks',
    title: 'Tasks',
    description:
      'Tasks in the spaces this connection may use: open ones by default, or done, or all; optionally only one record’s, only the person’s own, or only those due by a date.',
    needs: ['notes.read'],
    annotations: read,
    inputSchema: {
      type: 'object',
      properties: {
        spaceId,
        recordId: id,
        status: { type: 'string', enum: ['open', 'done', 'all'] },
        mine: { type: 'boolean', description: 'Only tasks assigned to the person this connection acts for.' },
        dueBy: { type: 'string', description: 'Only tasks due on or before this date (YYYY-MM-DD).' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'crm_create_record',
    title: 'Add a record',
    description:
      'Adds a lead, deal, contact, organization or application to a space. Search first: when the same person or company is already there (same email, or same website for a company), nothing is added and the existing record is answered instead. A new lead or deal may be assigned by the space’s own rules.',
    needs: ['records.create'],
    annotations: write,
    inputSchema: { type: 'object', properties: { spaceId, type, fields }, required: ['spaceId', 'type', 'fields'], additionalProperties: false },
  },
  {
    name: 'crm_update_record',
    title: 'Change a record',
    description:
      'Changes fields of a record, by field key (crm_describe_fields), e.g. moves a deal to another stage or fills in a company’s industry. Every change shows on the record’s timeline as done by this connection. Moving a deal or lead to a lost stage needs a lost reason (field lostReason).',
    needs: ['records.edit'],
    annotations: change,
    inputSchema: { type: 'object', properties: { id, fields }, required: ['id', 'fields'], additionalProperties: false },
  },
  {
    name: 'crm_delete_record',
    title: 'Delete a record',
    description: 'Deletes one record, with its notes and tasks. It can’t be undone; only use it when the person asked for it.',
    needs: ['records.delete'],
    annotations: remove,
    inputSchema: { type: 'object', properties: { id }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'crm_add_note',
    title: 'Add a note',
    description: 'Adds a note to a record (its Notes tab, and a line on its timeline): research findings, a summary, anything worth keeping. Write plain sentences; say where facts came from.',
    needs: ['notes.create'],
    annotations: write,
    inputSchema: {
      type: 'object',
      properties: { recordId: id, title: { type: 'string', description: 'A short title (optional).' }, content: { type: 'string', description: 'The note. Plain text; line breaks are kept.' } },
      required: ['recordId', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: 'crm_add_comment',
    title: 'Comment on a timeline',
    description: 'Writes a short comment on a record’s timeline, where the people working on it see it.',
    needs: ['notes.create'],
    annotations: write,
    inputSchema: { type: 'object', properties: { recordId: id, text: { type: 'string' } }, required: ['recordId', 'text'], additionalProperties: false },
  },
  {
    name: 'crm_add_task',
    title: 'Add a task',
    description: 'Adds a task, on a record or loose in a space: a title, and optionally a description, a due date, a priority and who it’s for ("me" is the person this connection acts for).',
    needs: ['notes.create'],
    annotations: write,
    inputSchema: {
      type: 'object',
      properties: {
        recordId: id,
        spaceId: { ...spaceId, description: 'Needed when the task isn’t on a record.' },
        title: { type: 'string' },
        description: { type: 'string' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD.' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        assignee: { type: 'string', description: '"me", or the name of someone the space is shared with.' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'crm_update_task',
    title: 'Change a task',
    description: 'Changes a task: mark it done, move its due date, or change its title, description or priority.',
    needs: ['notes.edit'],
    annotations: change,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The task’s id, from crm_list_tasks or crm_get_record.' },
        status: { type: 'string', enum: ['todo', 'in-progress', 'done', 'canceled'] },
        dueDate: { type: 'string', description: 'YYYY-MM-DD, or an empty string to clear it.' },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'crm_send_email',
    title: 'Send an email',
    description:
      'Sends an email to a lead or contact from the person’s own mailbox in LiferOS (it lands in their Sent folder and on the record’s timeline). Depending on this connection, it’s sent at once or first goes to the person for approval: then the answer says so, with a request id for get_request.',
    needs: ['records.read', 'sending'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        recordId: { ...id, description: 'The lead or contact to write to (their email address is used).' },
        subject: { type: 'string' },
        body: { type: 'string', description: 'The email, as plain text. Sign it as the person, not as an AI.' },
      },
      required: ['recordId', 'subject', 'body'],
      additionalProperties: false,
    },
  },
  {
    name: 'crm_send_message',
    title: 'Send a WhatsApp message or text',
    description:
      'Sends a WhatsApp message or a text (SMS, through the person’s phone) to a lead or contact, as the person. Depending on this connection, it’s sent at once or first goes to the person for approval (see get_request).',
    needs: ['records.read', 'sending'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        recordId: { ...id, description: 'The lead or contact to write to.' },
        text: { type: 'string' },
        channel: { type: 'string', enum: ['whatsapp', 'sms'], description: 'WhatsApp or a text; left out, WhatsApp when it’s linked, else a text.' },
      },
      required: ['recordId', 'text'],
      additionalProperties: false,
    },
  },
];
