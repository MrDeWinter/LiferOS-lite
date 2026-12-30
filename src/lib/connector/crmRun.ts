import type { CrmRecord, CrmRecordType, CrmSpace, PersonId } from '../../types/crm';
import { canEditSpace, canViewRecord, companyFor, crmState, visibleSpaces, type CrmState } from '../crm/store';
import { RECORD_TYPES as TYPE_DEFS, fieldOf, fieldPatch, recordTitle, statusesOf } from '../crm/schema';
import type { DisplayContext } from '../crm/display';
import { convert } from '../crm/importExport';
import type { AgentRef } from '../../types/crm';
// Plain JavaScript, shared with the server.
import { allows } from './areas.mjs';
import { Refused, clean, day, firstName, type AreaAccess, type ConnectorJob, type People, type Rights } from './shared';

/** One job's world: the person, their people, the connection, and the CRM as it is now. */
export class Run {
  readonly s: CrmState = crmState();
  constructor(
    readonly personId: PersonId,
    readonly people: People,
    readonly job: ConnectorJob,
  ) {}

  get c() {
    return this.job.connection;
  }

  get agent(): AgentRef {
    return { name: this.job.agent.name, ...(this.job.agent.via ? { via: this.job.agent.via } : {}), connectionId: this.c.id };
  }

  /** The CRM area's access. */
  get crm(): AreaAccess {
    return this.c.access.crm;
  }

  /** Whether the connection may do something in the CRM (`part.right`, or an outward action). */
  allows(need: string): boolean {
    return allows(this.c.access, 'crm', need);
  }

  /** The spaces this connection may use: the person's, narrowed to the ones it was given. */
  spaces(): CrmSpace[] {
    const all = visibleSpaces(this.s, this.personId);
    const given = this.crm.spaces ?? 'all';
    return given === 'all' ? all : all.filter((sp) => given.includes(sp.id));
  }

  space(id: unknown): CrmSpace {
    const space = this.spaces().find((sp) => sp.id === String(id ?? ''));
    if (!space) throw new Refused('This connection may not use that space (or there’s none with that id). crm_list_spaces gives the ones it may use.');
    return space;
  }

  may(type: CrmRecordType, right: keyof Rights): boolean {
    return this.allows(`${type}.read`) && this.allows(`${type}.${right}`);
  }

  need(type: CrmRecordType, right: keyof Rights) {
    if (!this.may(type, right)) {
      const what = { read: 'see', create: 'add', edit: 'change', delete: 'delete' }[right];
      throw new Refused(`This connection may not ${what} ${TYPE_DEFS[type].pluralLabel.toLowerCase()}. The person can change that in LiferOS (Settings → AI connections).`);
    }
  }

  /** The person may change things in the space (not only look). */
  needEdit(space: CrmSpace) {
    if (!canEditSpace(space, this.personId)) throw new Refused(`${this.c.actsFor || 'The person'} can only look at “${space.name}”, so nothing can be changed there.`);
  }

  record(id: unknown, right: keyof Rights = 'read'): CrmRecord {
    const record = this.s.records.find((r) => r.id === String(id ?? ''));
    const space = record ? this.spaces().find((sp) => sp.id === record.spaceId) : undefined;
    if (!record || !space || !canViewRecord(record, space, this.personId) || !this.may(record.type, 'read')) {
      throw new Refused('There’s no record with that id that this connection may see. crm_search finds records.');
    }
    this.need(record.type, right);
    return record;
  }

  spaceOf(record: CrmRecord): CrmSpace {
    return this.s.spaces.find((sp) => sp.id === record.spaceId)!;
  }

  ctx(space: CrmSpace): DisplayContext {
    const lookup = new Map<string, CrmRecord>();
    this.s.records.forEach((r) => r.spaceId === space.id && lookup.set(r.id, r));
    return { space, lookup, people: this.people };
  }

  personNameOf(id: string | undefined): string | undefined {
    if (!id) return undefined;
    if (id === this.personId) return this.c.actsFor || this.people[id]?.name || 'the person';
    return this.people[id]?.name?.split(' (')[0];
  }

  /** "me", a person's name or id, as the id of someone who can see the space. */
  personIn(space: CrmSpace, who: unknown): PersonId {
    const wanted = clean(who, 120).toLowerCase();
    if (!wanted || wanted === 'me' || wanted === this.personId.toLowerCase()) return this.personId;
    const ids = [space.ownerId, ...space.members.map((m) => m.personId)];
    const found = ids.find((id) => id.toLowerCase() === wanted || this.people[id]?.name?.toLowerCase().startsWith(wanted) || firstName(this.people[id]?.name ?? '').toLowerCase() === wanted);
    if (!found) throw new Refused(`Nobody called “${clean(who, 60)}” can see this space. Use "me", or the name of someone it’s shared with.`);
    return found;
  }

  stageLabel(record: CrmRecord): string | undefined {
    const status = (record as { status?: string }).status;
    if (!status) return undefined;
    return statusesOf(this.spaceOf(record), record.type).find((st) => st.id === status)?.label ?? status;
  }

  companyName(record: CrmRecord): string | undefined {
    const orgId = (record as { organizationId?: string }).organizationId;
    const org = orgId ? this.s.records.find((r) => r.id === orgId) : undefined;
    return org ? recordTitle(org) : ((record as { organizationName?: string; companyName?: string }).organizationName ?? (record as { companyName?: string }).companyName);
  }

  /** A record as one short line for the agent. */
  line(record: CrmRecord) {
    const email = (record as { email?: string }).email;
    const phone = (record as { phone?: string; mobile?: string }).mobile ?? (record as { phone?: string }).phone;
    return {
      id: record.id,
      type: record.type,
      name: recordTitle(record),
      ...(this.companyName(record) && record.type !== 'organization' ? { company: this.companyName(record) } : {}),
      ...(this.stageLabel(record) ? { stage: this.stageLabel(record) } : {}),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      ...(record.type === 'organization' && (record.website || record.domain) ? { website: record.website ?? record.domain } : {}),
      assignedTo: record.assignedTo.map((id) => this.personNameOf(id)).filter(Boolean),
      space: this.spaceOf(record).name,
      changed: day(record.updatedAt),
    };
  }

  /** What the agent sent for a field, as the value the field holds. */
  value(space: CrmSpace, type: CrmRecordType, key: string, given: unknown, record?: CrmRecord): unknown {
    const field = fieldOf(type, key, space);
    if (!field) throw new Refused(`${TYPE_DEFS[type].label}s have no field “${key}”. crm_describe_fields lists them.`);
    if (field.readOnly || field.kind === 'products' || key === 'ownerId' || key === 'createdAt' || key === 'updatedAt') throw new Refused(`“${field.label}” can’t be set from here.`);
    if (given === null || given === undefined || given === '' || (Array.isArray(given) && given.length === 0)) return undefined;
    switch (field.kind) {
      case 'money': {
        if (typeof given === 'object' && given && 'amount' in given) {
          const amount = Number((given as { amount: unknown }).amount);
          if (!Number.isFinite(amount)) throw new Refused(`“${field.label}” needs a number.`);
          return { amount, currency: clean((given as { currency?: unknown }).currency, 3).toUpperCase() || space.currency };
        }
        break;
      }
      case 'location': {
        if (typeof given === 'object' && given) {
          const g = given as Record<string, unknown>;
          const place = { city: clean(g.city, 80) || undefined, region: clean(g.region, 80) || undefined, country: clean(g.country, 80) || undefined };
          return place.city || place.region || place.country ? place : undefined;
        }
        const parts = clean(given, 200).split(',').map((p) => p.trim()).filter(Boolean);
        return parts.length ? { city: parts.length > 1 ? parts[0] : undefined, region: parts.length > 2 ? parts[1] : undefined, country: parts[parts.length - 1] } : undefined;
      }
      case 'people': {
        const list = Array.isArray(given) ? given : [given];
        return [...new Set(list.map((p) => this.personIn(space, p)))];
      }
      case 'person':
        return this.personIn(space, given);
      case 'tags':
        return Array.isArray(given) ? [...new Set(given.map((t) => clean(t, 80)).filter(Boolean))] : [...new Set(clean(given, 2000).split(/[,;|]/).map((t) => t.trim()).filter(Boolean))];
      case 'link': {
        const text = clean(given, 200);
        const byId = this.s.records.find((r) => r.id === text && r.spaceId === space.id && r.type === field.linkTo);
        if (byId) return byId.id;
        break;
      }
      case 'longText':
        return clean(given, 20_000);
      default:
        break;
    }
    const records = this.s.records.filter((r) => r.spaceId === space.id);
    const converted = convert(field, typeof given === 'number' || typeof given === 'boolean' ? given : clean(given, 2000), { space, type, people: this.people, records });
    if (converted.problem) throw new Refused(converted.problem.replace(/^“/, 'The value “'));
    // A company by a name that isn't in the space yet: added, when this connection may add companies.
    if (field.kind === 'link' && converted.value && typeof converted.value === 'object' && 'company' in (converted.value as object)) {
      const name = String((converted.value as { company: string }).company);
      this.need('organization', 'create');
      return companyFor(this.personId, space.id, name);
    }
    if (field.kind === 'link' && record && converted.value === record.id) throw new Refused('A record can’t point to itself.');
    return converted.value;
  }

  /** Field values (by key) as a change to a record, after checking each one. */
  patch(space: CrmSpace, type: CrmRecordType, fields: unknown, record?: CrmRecord): Partial<CrmRecord> {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Refused('fields must be an object of field keys and values.');
    let patch: Partial<CrmRecord> = {};
    let working = (record ?? { custom: {} }) as CrmRecord;
    for (const [key, given] of Object.entries(fields as Record<string, unknown>)) {
      const value = this.value(space, type, key, given, record);
      const next = fieldPatch({ ...working, ...patch } as CrmRecord, key, value);
      patch = { ...patch, ...next };
      working = { ...working, ...next } as CrmRecord;
    }
    return patch;
  }
}
