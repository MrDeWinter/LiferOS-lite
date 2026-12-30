// The Business's team tools (area `business`, see ../areas.mjs): only an organization's lead agent uses them, to see
// and arrange which areas of LiferOS each of its agents may use, never beyond what the person allowed the organization.
// Same rules as crm.mjs: `needs` are all required, `part.right` (`agents`, `specialists`).

import { SPECIALISTS } from '../team.mjs';

const read = { readOnlyHint: true };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });
const level = { type: 'string', enum: ['off', 'read', 'change', 'full'] };

export const BUSINESS_TOOLS = [
  {
    name: 'business_list_agents',
    title: 'Your agents’ access to LiferOS',
    description:
      'Every agent in this organization with the areas of LiferOS it may use (crm, pages, mail, academy, automation, odin, temple, social, business) and how far (off, read, change, full, or custom when the person set it part by part), who changed it last, and what the person allows the organization at most (its limit). An agent with an area off doesn’t see that area’s tools at all.',
    needs: ['agents.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'business_set_agent_access',
    title: 'Change an agent’s access to LiferOS',
    description:
      'Sets how far one agent may use some areas of LiferOS; areas not named stay as they are. Levels: off (it doesn’t see the area), read (looks, changes nothing), change (adds and changes, asks the person before anything reaches other people, doesn’t delete), full. Never more than the organization’s limit: what’s above it is lowered to it, and the answer says so. Give each agent only what its work needs: fewer tools make it quicker and surer. The person is told of every change and can undo it. The agent gets its new tools from its next run.',
    needs: ['agents.edit'],
    annotations: change,
    inputSchema: obj(
      {
        agent: text('The agent’s name or id, as business_list_agents gives it.'),
        areas: {
          type: 'object',
          description: 'Area → level, e.g. {"odin": "change", "crm": "off"}.',
          properties: { crm: level, pages: level, mail: level, academy: level, automation: level, odin: level, temple: level, social: level, business: level },
          additionalProperties: false,
        },
        why: text('One short sentence for the person: why this agent needs this (shown with the change).'),
      },
      ['agent', 'areas'],
    ),
  },
  {
    name: 'business_add_specialist',
    title: 'Add one of LiferOS’s specialists',
    description: `Adds one of LiferOS’s ready-made agents to this organization, reporting to you, on your own AI connection, with instructions made for its part of LiferOS and only that part’s access (within the organization’s limit). Prefer these to hiring your own for LiferOS work: they’re set up to be quick and to follow LiferOS’s rules. One of each; adding one that’s there answers the one there. The specialists: ${SPECIALISTS.map((s) => `${s.kind} (${s.name}: ${s.says})`).join(' ')}`,
    needs: ['specialists.create'],
    annotations: write,
    inputSchema: obj(
      {
        kind: { type: 'string', enum: SPECIALISTS.map((s) => s.kind) },
        why: text('One short sentence for the person: why the organization needs it (shown with the change).'),
      },
      ['kind'],
    ),
  },
];
