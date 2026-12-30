import type { AgentRef } from '../../types/crm';
import type { DisplayContext } from '../crm/display';

/**
 * What every area's tools share (Settings → AI connections): a connection as the window gets it, a call, its outcome,
 * and the few helpers each area's runner uses. Refusals are said to the agent in plain words.
 */

export type Right = 'read' | 'create' | 'edit' | 'delete';
export type Rights = Record<Right, boolean>;
export type Outward = 'never' | 'ask' | 'allowed';
export type AreaLevel = 'off' | 'read' | 'change' | 'full' | 'custom';

/** What a connection may do in one area of LiferOS (areas.mjs): each part's rights, and what reaches people. */
export interface AreaAccess {
  level: AreaLevel;
  rights: Record<string, Rights>;
  outward: Record<string, Outward>;
  /** CRM: the spaces it may use. */
  spaces?: 'all' | string[];
  /** Mail: the mailboxes it may use. */
  mailboxes?: 'all' | string[];
}

export type AreaId = 'crm' | 'pages' | 'mail' | 'calendar' | 'automation' | 'odin' | 'temple' | 'social' | 'worlds' | 'business';

/** A lead agent's change to another agent's access: who, when, why, and what it was before (for Undo). */
export interface AccessChange {
  name: string;
  agentId?: string;
  at: string;
  why?: string;
  before: Record<AreaId, AreaAccess>;
}

/** A connection as the server hands it over (everything but its key). */
export interface ConnectionView {
  id: string;
  name: string;
  app: 'business' | 'other';
  /**
   * The Business: its organization, its own entry for LiferOS, and whether it switched that on (`problem` while the
   * last try failed). Connected agent by agent (`perAgent`), the organization's connection is only its limit, and each
   * agent has its own (`agentId`, `limitId`; `lead` for the agent that arranges the team).
   */
  business?: {
    companyId: string;
    companyName: string;
    paperclipConnectionId?: string;
    on?: boolean;
    problem?: string;
    checkedAt?: string;
    perAgent?: boolean;
    agentId?: string;
    agentName?: string;
    limitId?: string;
    lead?: boolean;
    changedBy?: AccessChange;
  };
  actsFor?: string;
  /** What it may do, area by area. */
  access: Record<AreaId, AreaAccess>;
  changesPerHour: number;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  tokenHint: string;
}

export interface ConnectorJob {
  id: string;
  connection: ConnectionView;
  tool: string;
  args: Record<string, unknown>;
  agent: AgentRef & { agentId?: string };
  at: string;
}

export type Outcome = { ok: true; result: unknown; summary: string } | { ok: false; error: string };

export type People = DisplayContext['people'];

/** A refusal or a mistake, said to the agent in plain words. */
export class Refused extends Error {}

export const SMALL = 25;
export const firstName = (name: string) => name.split(' ')[0] ?? name;
export const day = (iso: string | undefined) => (iso ? iso.slice(0, 10) : undefined);
export const clean = (value: unknown, max = 5000) => String(value ?? '').trim().slice(0, max);

/** A date the agent sent, when it's a real one written YYYY-MM-DD. */
export const validDay = (value: unknown): string | undefined => {
  const text = clean(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) ? text : undefined;
};

/** Plain text an agent wrote as simple HTML: blank lines start paragraphs, single line breaks stay. */
export const textToHtml = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`)
    .join('');
