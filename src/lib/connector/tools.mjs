// LiferOS as AI apps see it, through LiferOS's MCP connection (Settings → AI connections): every area's tools (tools/*.mjs),
// what each one does (written for the agent that reads it), what it takes, and which rights it needs (areas.mjs).
// Shared by the server (vite-plugins/connector/server.mjs lists a connection's tools) and the page
// (src/lib/connector/executor.ts runs them, checking the same rights again).

import { AREAS, LEVEL_LABELS, allows, areaOf, areasOn } from './areas.mjs';
import { CRM_TOOLS } from './tools/crm.mjs';
import { CRM_MORE_TOOLS } from './tools/crmMore.mjs';
import { PAGES_TOOLS } from './tools/pages.mjs';
import { MAIL_TOOLS } from './tools/mail.mjs';
import { CALENDAR_TOOLS } from './tools/calendar.mjs';
import { ODIN_TOOLS } from './tools/odin.mjs';
import { AUTOMATION_TOOLS } from './tools/automation.mjs';
import { TEMPLE_TOOLS } from './tools/temple.mjs';
import { SOCIAL_TOOLS } from './tools/social.mjs';
import { WORLDS_TOOLS } from './tools/worlds.mjs';
import { BUSINESS_TOOLS } from './tools/business.mjs';

export { AREAS, RECORD_PARTS, accessFromLegacy, accessFromLevels, clampAccess, normalizeAccess, presetArea, withNewParts, withoutBusinessArea } from './areas.mjs';

/** The most changes a connection makes in an hour (a safety net against an agent going round in circles). */
export const DEFAULT_CHANGES_PER_HOUR = 100;

/** Requests waiting for the person's approval, from any area. */
const GET_REQUEST = {
  name: 'get_request',
  title: 'A request waiting for approval',
  description: 'What happened to something this connection asked to do and that needed the person’s approval (a send, a share, a run): waiting, done, declined, or why it failed.',
  anyOutward: true,
  annotations: { readOnlyHint: true },
  inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The request id the earlier answer gave.' } }, required: ['id'], additionalProperties: false },
};

/** Every tool, each with the area it belongs to. */
export const TOOLS = [...[...CRM_TOOLS, ...CRM_MORE_TOOLS].map((t) => ({ area: 'crm', ...t })), ...PAGES_TOOLS.map((t) => ({ area: 'pages', ...t })), ...MAIL_TOOLS.map((t) => ({ area: 'mail', ...t })), ...CALENDAR_TOOLS.map((t) => ({ area: 'calendar', ...t })),...ODIN_TOOLS.map((t) => ({ area: 'odin', ...t })), ...AUTOMATION_TOOLS.map((t) => ({ area: 'automation', ...t })), ...TEMPLE_TOOLS.map((t) => ({ area: 'temple', ...t })), ...SOCIAL_TOOLS.map((t) => ({ area: 'social', ...t })), ...WORLDS_TOOLS.map((t) => ({ area: 'worlds', ...t })), ...BUSINESS_TOOLS.map((t) => ({ area: 'business', ...t })), GET_REQUEST];

/**
 * Whether a connection may use a tool at all (the page checks each call in detail). The team's tools are only for
 * an organization's lead agent, on its own connection (the server marks it `business.lead`).
 */
export function mayUse(connection, tool) {
  const access = connection?.access;
  if (tool.anyOutward) return AREAS.some((area) => area.ready && (area.outward ?? []).some((o) => allows(access, area.id, o.id)));
  if (!areaOf(tool.area)?.ready) return false;
  if (tool.area === 'business' && !(connection?.app === 'business' && connection.business?.agentId && connection.business.lead)) return false;
  return (tool.needs ?? []).every((need) => allows(access, tool.area, need));
}

/** The tools a connection may use, as MCP lists them. */
export function toolsFor(connection) {
  return TOOLS.filter((tool) => mayUse(connection, tool)).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations: { title, ...annotations } }));
}

const OUTWARD_SAYS = { never: 'never', ask: 'asks the person first', allowed: 'goes ahead' };

/** Instructions an AI app reads when it connects (MCP initialize). */
export function instructionsFor(connection, personName) {
  const who = personName || 'the person';
  const access = connection?.access ?? {};
  const lead = Boolean(connection?.business?.agentId && connection.business.lead);
  const areas = areasOn(access).filter((a) => a.id !== 'business' || lead);
  const lines = [
    `This is ${who}’s LiferOS. You act for ${who}: everything you change shows as done by this connection.`,
    areas.length
      ? `You may use: ${areas.map((a) => `${a.label} (${LEVEL_LABELS[access[a.id].level].toLowerCase()})`).join(', ')}. Tools are named by area (crm_…, pages_…, mail_…, calendar_…, odin_…, automation_…, temple_…, social_…, worlds_…, business_…); a tool you don’t see is one this connection may not use.`
      : connection?.business?.agentId
        ? 'You may not use anything in LiferOS yet. Your organization’s lead agent, or the person (Settings → AI connections), decides which areas each agent may use.'
        : 'This connection may not use anything in LiferOS yet: the person decides what it may do in LiferOS (Settings → AI connections).',
  ];
  if (connection?.business?.agentId && areas.length) {
    lines.push('Each agent in your organization has its own access, so another agent may use areas you can’t: hand it work that needs them.');
  }
  if (access.crm && areas.some((a) => a.id === 'crm')) {
    lines.push('CRM: start with crm_list_spaces. Search (crm_search) before adding anyone, so nobody is added twice. Use crm_describe_fields for field keys.');
  }
  if (access.pages && areas.some((a) => a.id === 'pages')) {
    lines.push('Pages & boards: documents are read and written as Markdown (pages_get_page, pages_update_page); read a page before changing it, and prefer append or replace to rewriting it whole. Boards: pages_list_boards, then pages_get_board for column and card ids.');
  }
  if (access.mail && areas.some((a) => a.id === 'mail')) {
    lines.push('Mail: emails are found by folder and number (uid): mail_list_emails or mail_search, then mail_read_email. Reading never marks an email read unless you ask. What you send carries the person’s signature and goes on the CRM timelines of the CRM people it’s to. Mail’s contacts (mail_list_contacts) are people the person writes to outside the CRM; mail_send takes a contact’s name in place of an address.');
  }
  if (access.calendar && areas.some((a) => a.id === 'calendar')) {
    lines.push('Calendar: times are ISO 8601 with their offset; calendar_list_events shows each time an event happens. Find a time with calendar_find_time before proposing one. Adding a meeting doesn’t invite anyone: calendar_send_invitations sends the invitation from the person’s own mailbox, as they allowed. Online meetings get a Google Meet link (online: "meet").');
  }
  if (access.odin && areas.some((a) => a.id === 'odin')) {
    lines.push('Odin: live data (flights, ships, fires, satellites, world events, conflicts, weather and news, markets, economies, leaders, companies, history) works any time; the globe tools show things on the person’s screen while Odin is open there (odin_open opens it). Say where data comes from, and that it’s live: it changes by the minute.');
  }
  if (access.automation && areas.some((a) => a.id === 'automation')) {
    lines.push('Automation: the person’s flows in Activepieces. Read a flow (automation_get_flow) before changing it, and send its definition back with only what you meant to change. A flow that’s switched on runs by itself: switching one on, publishing one that’s on, and running one follow what the person allowed for running flows.');
  }
  if (access.temple && areas.some((a) => a.id === 'temple')) {
    lines.push(
      'The Temple: the person’s life as a game, where XP comes only from fixed rules for what they really did. Never invent progress. New quests are suggestions they accept (temple_suggest_quest); claim a quest, tick a habit or a goal’s step for them only when they told you in this conversation that they did it, quoting them. Their journal, body and calendar are private: read them only to help them, never pass them on, and never diagnose.',
    );
  }
  if (access.social && areas.some((a) => a.id === 'social')) {
    lines.push(
      'Social: the person’s posts to their social accounts. social_list_accounts shows where posts can go and what each network accepts; social_create_post writes a draft (never posted by itself) and answers with `problems` to fix. Write only what the person asked for or told you: never invent facts, quotes or links, and never post as if you were them without their say. Scheduling and posting make a post public, so they follow what the person allowed; a draft is always safe. Pictures are added by the person; you can put the ones in the library on a post.',
    );
  }
  if (access.worlds && areas.some((a) => a.id === 'worlds')) {
    lines.push(
      'Worlds: the person’s story worlds, whose cards are their characters, places, groups, things and events. Names of a world’s cards link to them by themselves wherever they’re written, so write names as they are. Check worlds_list_cards before making a card so nothing is made twice. It’s the person’s fiction: add only what they asked for or told you, and keep to what the world already says. Maps are the person’s own pictures, which you don’t see: positions are the picture’s pixels from worlds_get_map, so place things near what’s already on a map (near) rather than guessing coordinates. Dates on timelines are written the world’s way (worlds_get_calendar), and a tree’s relations read from the first person to the second (“Mira Vell — Parent of — Tamsin Vell”). A story’s prose is the author’s: your text for a chapter goes in as a new draft (worlds_write_draft), and feedback as notes. A canvas is the person’s planning board: read it (worlds_get_canvas) before adding, put new things inside the frame they belong to, and show the world’s own cards on it (kind card) rather than notes that repeat a card’s name.',
    );
  }
  if (lead && areas.some((a) => a.id === 'business')) {
    lines.push(
      'The team: you arrange which areas of LiferOS each agent in this organization may use (business_list_agents, then business_set_agent_access), within what the person allows the organization. Give each agent only the areas its work needs: an agent with fewer tools answers sooner. When the person asks you to change an agent’s access, do it with these tools; the person is told of each change and can undo it. For LiferOS work, add LiferOS’s own specialists (business_add_specialist) rather than hiring your own: they come set up for their part. You may use LiferOS yourself only as far as your own access goes; hand changes to the agent whose part it is.',
    );
  }
  for (const area of areas) {
    for (const o of area.outward ?? []) {
      const how = access[area.id].outward?.[o.id] ?? 'never';
      lines.push(`${area.label}, ${o.label.toLowerCase()}: ${OUTWARD_SAYS[how]}.${how === 'ask' ? ' When an answer says it’s waiting for approval, don’t do it again: get_request tells what became of it.' : ''}`);
    }
  }
  lines.push(
    'Never make facts up: write only what you found or were told, and say where it came from.',
    'Never ask for or pass on keys, passwords or tokens: LiferOS keeps them to itself.',
    'It works while LiferOS is open on the computer it runs on.',
  );
  return lines.join('\n');
}
