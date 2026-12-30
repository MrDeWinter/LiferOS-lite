import React, { useState } from 'react';
import type { CrmSpace } from '../../types/crm';
import type { AreaAccess, AreaId, AreaLevel, Outward } from '../../lib/connector/executor';
// Plain JavaScript, shared with the server.
import { AREAS, LEVEL_LABELS, OUTWARD_LABELS, RIGHTS as RIGHT_LIST, RIGHT_LABELS as RIGHT_NAMES, clampAccess, levelOf, presetArea } from '../../lib/connector/areas.mjs';
import { SegmentedControl } from '../ui/SegmentedControl';
import { usePeople } from '../../lib/people';
import { useMailStore } from '../../lib/mail/accounts';
import { FormField, TextInput } from './forms';

/**
 * What a connection may do in LiferOS, area by area (areas.mjs): a quick setting per area (Off, Read, Change,
 * Full) and, opened, each part's rights, what reaches people (never, ask first, allowed) and where (the CRM's
 * spaces, Mail's mailboxes). The person decides all of it; areas that aren't built yet are shown as coming, and stay off.
 */

type Right = 'read' | 'create' | 'edit' | 'delete';
const RIGHTS = RIGHT_LIST as Right[];
const RIGHT_LABELS = RIGHT_NAMES as Record<Right, string>;
export type Access = Record<AreaId, AreaAccess>;
export interface Settings {
  access: Access;
  changesPerHour: number;
}

interface AreaDef {
  id: AreaId;
  label: string;
  says: string;
  ready: boolean;
  soon?: string;
  /** Only The Business's connections have it (its team). */
  businessOnly?: boolean;
  scope?: 'spaces' | 'mailboxes';
  /** `private` parts (the Temple's journal and body) are only ever on by the person's own tick. */
  parts: { id: string; label: string; rights?: Right[]; private?: boolean; short?: string }[];
  outward?: { id: string; label: string; verb: string }[];
}
const AREA_DEFS = AREAS as AreaDef[];
const QUICK: Exclude<AreaLevel, 'custom'>[] = ['off', 'read', 'change', 'full'];
const OUTWARDS: Outward[] = ['never', 'ask', 'allowed'];

/** One area kept within an organization's limit for it. */
const withinLimit = (area: AreaDef, value: AreaAccess, limit: AreaAccess | undefined): AreaAccess =>
  limit ? ((clampAccess({ [area.id]: value }, { [area.id]: limit }) as Access)[area.id] ?? value) : value;
const QUICK_SAYS: Record<AreaLevel, string> = {
  off: 'Nothing here.',
  read: 'Looks; changes nothing.',
  change: 'Adds and changes, and asks you before anything reaches other people. Doesn’t delete.',
  full: 'Everything, deleting, sending and sharing included, without asking. Only for an app you trust like yourself.',
  custom: 'Set part by part (see the details).',
};

/** Every area at one quick setting (areas that aren't built yet stay off). */
export function accessAt(levels: Partial<Record<AreaId, Exclude<AreaLevel, 'custom'>>>): Access {
  return Object.fromEntries(AREA_DEFS.map((area) => [area.id, presetArea(area, area.ready ? (levels[area.id] ?? 'off') : 'off')])) as Access;
}

/** What a connection may do, in a few words per area it may use. */
export function describeAccess(access: Access, spaces: CrmSpace[]): string {
  const parts = AREA_DEFS.filter((area) => area.ready && access[area.id] && access[area.id].level !== 'off').map((area) => {
    const a = access[area.id];
    const sends = (area.outward ?? [])
      .map((o) => ({ o, how: a.outward?.[o.id] ?? 'never' }))
      .filter(({ how }) => how !== 'never')
      .map(({ o, how }) => `${how === 'ask' ? 'asks before it ' : ''}${o.verb}`);
    const where =
      area.scope === 'spaces' && a.spaces && a.spaces !== 'all'
        ? ` in ${a.spaces.length === 1 ? (spaces.find((sp) => sp.id === (a.spaces as string[])[0])?.name ?? 'one space') : `${a.spaces.length} spaces`}`
        : area.scope === 'mailboxes' && a.mailboxes && a.mailboxes !== 'all'
          ? ` in ${a.mailboxes.length === 1 ? 'one mailbox' : `${a.mailboxes.length} mailboxes`}`
          : '';
    const reads = area.parts.filter((part) => part.private && a.rights?.[part.id]?.read).map((part) => part.short ?? part.label);
    return `${area.label}: ${LEVEL_LABELS[a.level].toLowerCase()}${where}${reads.length ? ` with ${reads.join(' and ')}` : ''}${sends.length ? `, ${sends.join(', ')}` : ''}`;
  });
  return parts.length ? `${parts.join(' · ')}.` : 'Nothing in LiferOS yet.';
}

/** The areas a connection may use, for its card. */
export const areasInUse = (access: Access) =>
  AREA_DEFS.filter((area) => area.ready && access[area.id] && access[area.id].level !== 'off').map((area) => ({ id: area.id, label: area.label, level: LEVEL_LABELS[access[area.id].level] }));

/** Where an area may work: the CRM's spaces, Mail's mailboxes. */
type Place = { id: string; label: string };
const SCOPE_WORDS = { spaces: { all: 'All your spaces', none: 'No spaces yet.' }, mailboxes: { all: 'All your mailboxes', none: 'No mailbox is set up on this computer yet (Workspace → Mail adds one).' } };

/**
 * One area. With `limit` (an agent of an organization), only what the organization may do is offered: quick settings
 * up to its level, its rights, what reaches people at most as it allows, and its spaces or mailboxes.
 */
const AreaRow: React.FC<{ area: AreaDef; value: AreaAccess; onChange: (next: AreaAccess) => void; places: Place[]; limit?: AreaAccess }> = ({ area, value, onChange, places: allPlaces, limit }) => {
  const [open, setOpen] = useState(false);
  const keep = (next: AreaAccess) => onChange(withinLimit(area, next, limit));
  const set = (next: Omit<AreaAccess, 'level'>) => keep({ ...next, level: levelOf(area, next) as AreaLevel });
  const scope = area.scope;
  const given = scope ? value[scope] : undefined;
  const chosen = given && given !== 'all' ? new Set(given) : null;
  const allowedPlaces = scope && limit && limit[scope] && limit[scope] !== 'all' ? new Set(limit[scope] as string[]) : null;
  const places = allowedPlaces ? allPlaces.filter((p) => allowedPlaces.has(p.id)) : allPlaces;
  // Quick settings up to the organization's (all of them when it's set part by part; the result is kept within it).
  const quick = limit && limit.level !== 'custom' ? QUICK.slice(0, QUICK.indexOf(limit.level as Exclude<AreaLevel, 'custom'>) + 1) : QUICK;
  // Private parts: never given by a quick setting, kept as they are across them, off with the rest of the area.
  const privateParts = area.parts.filter((part) => part.private);
  const ownPrivate = (next: AreaAccess): AreaAccess =>
    next.level === 'off' ? next : { ...next, rights: { ...next.rights, ...Object.fromEntries(privateParts.map((part) => [part.id, value.rights[part.id] ?? { read: false, create: false, edit: false, delete: false }])) } };
  if (!area.ready || (limit && limit.level === 'off')) {
    return (
      <section className="crm-conn__area" data-off="" aria-label={area.label}>
        <div className="crm-conn__area-head">
          <span className="crm-conn__area-name">{area.label}</span>
          <span className="crm-custom__chip">{!area.ready ? (area.soon ?? 'Coming next') : 'Not for this organization'}</span>
        </div>
        <p className="crm-custom__note">{!area.ready ? area.says : `${area.says} The organization may not use it: raise its limit first.`}</p>
      </section>
    );
  }
  return (
    <section className="crm-conn__area" data-off={value.level === 'off' ? '' : undefined} aria-label={area.label}>
      <div className="crm-conn__area-head">
        <span className="crm-conn__area-name">{area.label}</span>
        <SegmentedControl
          ariaLabel={`${area.label}: what it may do`}
          value={value.level === 'custom' ? '' : value.level}
          onChange={(level) => keep(ownPrivate({ ...presetArea(area, level), ...(area.scope ? { [area.scope]: value[area.scope] ?? 'all' } : {}) } as AreaAccess))}
          options={quick.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
        />
      </div>
      <p className="crm-custom__note">
        {area.says} {QUICK_SAYS[value.level]}
        {limit && limit.level !== 'full' ? ` The organization may use it at most as ${LEVEL_LABELS[limit.level].toLowerCase()}.` : ''}
      </p>
      {value.level !== 'off' && privateParts.length > 0 && (
        <div className="crm-conn__private" role="group" aria-label={`${area.label}: private`}>
          <span className="crm-form__label">Private: only if you tick it</span>
          {privateParts.map((part) => {
            const closed = Boolean(limit && !limit.rights[part.id]?.read);
            return (
              <label key={part.id} className="crm-custom__check" title={closed ? 'The organization may not read it: tick it for the organization first.' : undefined}>
                <input
                  type="checkbox"
                  checked={Boolean(value.rights[part.id]?.read)}
                  disabled={closed}
                  onChange={(e) => set({ ...value, rights: { ...value.rights, [part.id]: { read: e.target.checked, create: false, edit: false, delete: false } } })}
                />
                {part.label}
                {closed ? ' (not for this organization)' : ''}
              </label>
            );
          })}
        </div>
      )}
      {value.level !== 'off' && (
        <button type="button" className="btn-modern-ghost crm-conn__more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Hide the details' : 'Change each part on its own'}
        </button>
      )}
      {open && value.level !== 'off' && (
        <div className="crm-conn__details">
          {scope && (
            <FormField label="Where" wide>
              <div className="crm-custom__people">
                <label className="crm-custom__check">
                  <input type="radio" name={`conn-${area.id}-scope`} checked={!chosen} onChange={() => keep({ ...value, [scope]: 'all' })} />
                  {allowedPlaces ? 'All the organization may use' : SCOPE_WORDS[scope].all}
                </label>
                <label className="crm-custom__check">
                  <input type="radio" name={`conn-${area.id}-scope`} checked={Boolean(chosen)} disabled={!places.length} onChange={() => keep({ ...value, [scope]: places.slice(0, 1).map((p) => p.id) })} />
                  Only these
                </label>
              </div>
              {!places.length && <p className="crm-custom__note">{SCOPE_WORDS[scope].none}</p>}
              {chosen && (
                <div className="crm-custom__people" style={{ marginTop: '0.4rem' }}>
                  {places.map((p) => (
                    <label key={p.id} className="crm-custom__check">
                      <input type="checkbox" checked={chosen.has(p.id)} onChange={(e) => keep({ ...value, [scope]: e.target.checked ? [...chosen, p.id] : [...chosen].filter((id) => id !== p.id) })} />
                      {p.label}
                    </label>
                  ))}
                </div>
              )}
            </FormField>
          )}
          <table className="crm-conn__rights">
            <thead>
              <tr>
                <th scope="col">
                  <span className="crm-form__label">{area.label}</span>
                </th>
                {RIGHTS.map((r: Right) => (
                  <th key={r} scope="col">
                    {RIGHT_LABELS[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {area.parts.filter((part) => !part.private).map((part) => {
                const applies = part.rights ?? RIGHTS;
                const now = value.rights[part.id] ?? { read: false, create: false, edit: false, delete: false };
                return (
                  <tr key={part.id}>
                    <th scope="row">{part.label}</th>
                    {RIGHTS.map((r: Right) => (
                      <td key={r}>
                        {applies.includes(r) ? (
                          <input
                            type="checkbox"
                            aria-label={`${RIGHT_LABELS[r]}: ${part.label}`}
                            checked={Boolean(now[r])}
                            disabled={(r !== 'read' && applies.includes('read') && !now.read) || Boolean(limit && !limit.rights[part.id]?.[r])}
                            onChange={(e) => {
                              let next = { ...now, [r]: e.target.checked };
                              // What it can't see, it can't add to, change or delete either.
                              if (r === 'read' && !e.target.checked) next = { read: false, create: false, edit: false, delete: false };
                              set({ ...value, rights: { ...value.rights, [part.id]: next } });
                            }}
                          />
                        ) : (
                          <span className="crm-conn__na" aria-hidden="true">–</span>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(area.outward ?? []).map((o) => (
            <FormField key={o.id} label={o.label} wide>
              <SegmentedControl
                ariaLabel={o.label}
                value={value.outward?.[o.id] ?? 'never'}
                onChange={(how) => set({ ...value, outward: { ...value.outward, [o.id]: how as Outward } })}
                options={OUTWARDS.slice(0, limit ? OUTWARDS.indexOf(limit.outward?.[o.id] ?? 'never') + 1 : OUTWARDS.length).map((v) => ({ value: v, label: OUTWARD_LABELS[v] }))}
              />
            </FormField>
          ))}
        </div>
      )}
    </section>
  );
};

/**
 * What a connection may do: every area, and the hourly safety net. `team` shows The Business's team area (an
 * organization's, or its lead agent's); `limit` keeps an agent within its organization's, and then the hourly safety
 * net is the organization's.
 */
export const AccessFields: React.FC<{ value: Settings; onChange: (next: Settings) => void; spaces: CrmSpace[]; team?: boolean; limit?: Access; label?: string }> = ({
  value,
  onChange,
  spaces,
  team = false,
  limit,
  label = 'What it may do in LiferOS',
}) => {
  const { me } = usePeople();
  // The person's mailboxes on this computer, by address (nothing else of them is shown or sent).
  const mailboxes = useMailStore(me.id).accounts.map((box) => ({ id: box.id, label: box.email }));
  const places = { spaces: spaces.map((sp) => ({ id: sp.id, label: `${sp.icon} ${sp.name}` })), mailboxes };
  return (
    <>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">{label}</span>
        <div className="crm-conn__areas">
          {AREA_DEFS.filter((area) => team || !area.businessOnly).map((area) => (
            <AreaRow
              key={area.id}
              area={area}
              value={value.access[area.id] ?? presetArea(area, 'off')}
              onChange={(next) => onChange({ ...value, access: { ...value.access, [area.id]: next } })}
              places={area.scope ? places[area.scope] : []}
              limit={limit ? (limit[area.id] ?? presetArea(area, 'off')) : undefined}
            />
          ))}
        </div>
      </div>
      {!limit && (
        <FormField label="At most this many changes an hour" hint="A safety net: an agent going round in circles stops here.">
          <TextInput type="number" min={1} max={10000} value={value.changesPerHour} onChange={(e) => onChange({ ...value, changesPerHour: Math.max(1, Number(e.target.value) || 1) })} style={{ width: '7rem' }} />
        </FormField>
      )}
    </>
  );
};
